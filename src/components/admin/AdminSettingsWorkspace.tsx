import type { AppRole } from "@/lib/auth/session";
import { ChangePasswordCard } from "@/components/settings/ChangePasswordCard";

interface AdminSettingsWorkspaceProps {
  account: {
    id: string;
    email: string;
    username: string;
    fullName: string;
    role: AppRole;
    status: string;
  };
}

export function AdminSettingsWorkspace({ account }: AdminSettingsWorkspaceProps) {
  return (
    <div className="max-w-narrow space-y-6 text-admin">
      <div className="space-y-1">
        <h1 className="font-display text-display-m text-ink">
          Admin Account &amp; Security Settings
        </h1>
        <p className="text-ui font-read text-ink-soft">
          Manage your staff credentials and update your login password.
        </p>
      </div>

      {/* Verified Staff Identity Card */}
      <section className="sheet-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-3">
          <h2 className="text-section font-ui font-semibold text-ink">
            Staff Account Identity
          </h2>
          <span className="px-2.5 py-0.5 rounded-xs border border-lapis-border bg-lapis-tint text-caption font-mono uppercase text-lapis font-semibold">
            {account.role} · {account.status}
          </span>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-ui">
          <div>
            <dt className="text-caption font-mono uppercase text-ink-muted">
              Full Name
            </dt>
            <dd className="font-semibold text-ink mt-0.5">
              {account.fullName}
            </dd>
          </div>
          <div>
            <dt className="text-caption font-mono uppercase text-ink-muted">
              Username
            </dt>
            <dd className="font-mono text-ink mt-0.5">@{account.username}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-caption font-mono uppercase text-ink-muted">
              Login Email
            </dt>
            <dd className="font-mono text-ink mt-0.5">{account.email}</dd>
          </div>
        </dl>
      </section>

      <ChangePasswordCard
        userEmail={account.email}
        title="Change Admin Password"
        description="Verify your current password before rotating your login credentials."
      />
    </div>
  );
}
