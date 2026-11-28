import "server-only";

import { createHash, randomUUID } from "node:crypto";

import { decodeBase64Url } from "@/server/lib/email";
import type { Account } from "@/server/lib/users";

const DEMO_PREFIX = "demo-";
const DEMO_OWNER_RE =
  /^demo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEMO_TENANT_RE =
  /^(demo-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-(primary|ops|mock-\d+)$/i;

type Header = { name: string; value: string };
type DemoAccountKind = "primary" | "ops" | `mock-${number}`;
type DemoMessage = {
  id: string;
  threadId: string;
  from: string;
  to: string;
  subject: string;
  snippet: string;
  body: string;
  internalDate: string;
  labelIds: string[];
  messageIdHeader: string;
  references?: string;
  listUnsubscribe?: string;
  listUnsubscribePost?: string;
};
type DemoDraft = {
  id: string;
  messageId: string;
  raw: string;
  internalDate: string;
};
type DemoEvent = {
  id: string;
  summary: string;
  description?: string;
  location?: string;
  status?: string;
  start?: { date?: string; dateTime?: string; timeZone?: string };
  end?: { date?: string; dateTime?: string; timeZone?: string };
  attendees?: { email?: string; displayName?: string }[];
  htmlLink?: string;
  createdAt?: Date | null;
};
export type DemoDocument = {
  tenantId: string;
  accountId: string;
  messageId: string;
  attachmentId: string;
  filename: string;
  mimeType: string;
  category: string;
  sizeBytes: number;
  contentHash: string;
  receivedAt: Date;
  sender: string;
  subject: string;
  pinned: boolean;
  pinnedAt: Date | null;
  accountEmail: string;
  text: string;
  bytes: Buffer;
};

type DemoMailbox = {
  account: Account;
  messages: DemoMessage[];
  drafts: DemoDraft[];
  events: DemoEvent[];
  documents: DemoDocument[];
  counters: {
    message: number;
    draft: number;
    event: number;
  };
};

const stores = new Map<string, DemoMailbox>();
const extraAccountsByOwner = new Map<string, Account[]>();
const demoProOwners = new Set<string>();
const MOCK_ACCOUNT_COLORS = [
  "#7c3aed",
  "#db2777",
  "#f59e0b",
  "#0f766e",
  "#4f46e5",
  "#dc2626",
];

export function newDemoSessionId(): string {
  return `${DEMO_PREFIX}${randomUUID()}`;
}

export function isDemoId(id: string | null | undefined): id is string {
  return typeof id === "string" && DEMO_OWNER_RE.test(id);
}

export function demoOwnerFromTenant(tenantId: string): string | null {
  return DEMO_TENANT_RE.exec(tenantId)?.[1] ?? null;
}

export function isDemoTenant(
  tenantId: string | null | undefined,
): tenantId is string {
  return Boolean(tenantId && demoOwnerFromTenant(tenantId));
}

export function demoTenantId(
  ownerId: string,
  account: DemoAccountKind,
): string {
  return `${ownerId}-${account}`;
}

function baseDemoAccounts(ownerId: string): Account[] {
  const primaryTenant = demoTenantId(ownerId, "primary");
  const opsTenant = demoTenantId(ownerId, "ops");
  return [
    {
      id: primaryTenant,
      tenantId: primaryTenant,
      email: "judge.demo@helm.test",
      label: "Hackathon Judge",
      color: "#0284c7",
      isPrimary: true,
    },
    {
      id: opsTenant,
      tenantId: opsTenant,
      email: "ops.demo@helm.test",
      label: "Ops Demo",
      color: "#16a34a",
      isPrimary: false,
    },
  ];
}

export function getDemoAccounts(ownerId: string): Account[] {
  return [
    ...baseDemoAccounts(ownerId),
    ...(extraAccountsByOwner.get(ownerId) ?? []),
  ];
}

export function addDemoMockAccount(ownerId: string): Account {
  if (!isDemoId(ownerId)) {
    throw new Error("unknown demo owner");
  }
  const existing = extraAccountsByOwner.get(ownerId) ?? [];
  const next = existing.length + 1;
  const tenantId = demoTenantId(ownerId, `mock-${next}`);
  const account: Account = {
    id: tenantId,
    tenantId,
    email: `mock${next}.demo@helm.test`,
    label: `Mock Account ${next}`,
    color: MOCK_ACCOUNT_COLORS[(next - 1) % MOCK_ACCOUNT_COLORS.length] ?? null,
    isPrimary: false,
  };
  extraAccountsByOwner.set(ownerId, [...existing, account]);
  return account;
}

export function isDemoPro(ownerId: string): boolean {
  return demoProOwners.has(ownerId);
}

export function activateDemoPro(ownerId: string): void {
  if (!isDemoId(ownerId)) {
    throw new Error("unknown demo owner");
  }
  demoProOwners.add(ownerId);
}

export function demoAccountForTenant(tenantId: string): Account | null {
  const owner = demoOwnerFromTenant(tenantId);
  if (!owner) return null;
  return getDemoAccounts(owner).find((a) => a.tenantId === tenantId) ?? null;
}

function nowMs(): number {
  return Date.now();
}

function daysAgo(days: number, hour = 9, minute = 0): string {
  const d = new Date(nowMs() - days * 86_400_000);
  d.setHours(hour, minute, 0, 0);
  return String(d.getTime());
}

function isoDayOffset(days: number, hour: number, minute = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

function dateOnlyOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function hashBytes(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function textDocBytes(title: string, body: string): Buffer {
  return Buffer.from(`${title}\n\n${body}\n`, "utf8");
}

function pngBytes(): Buffer {
  return Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=",
    "base64",
  );
}

function headersFor(message: DemoMessage): Header[] {
  return [
    { name: "From", value: message.from },
    { name: "To", value: message.to },
    { name: "Subject", value: message.subject },
    {
      name: "Date",
      value: new Date(Number(message.internalDate)).toUTCString(),
    },
    { name: "Message-ID", value: message.messageIdHeader },
    ...(message.references
      ? [{ name: "References", value: message.references }]
      : []),
    ...(message.listUnsubscribe
      ? [{ name: "List-Unsubscribe", value: message.listUnsubscribe }]
      : []),
    ...(message.listUnsubscribePost
      ? [{ name: "List-Unsubscribe-Post", value: message.listUnsubscribePost }]
      : []),
  ];
}

function payloadFor(message: DemoMessage) {
  return {
    mimeType: "text/plain",
    headers: headersFor(message),
    body: {
      data: Buffer.from(message.body, "utf8").toString("base64url"),
    },
  };
}

function entity<T extends Record<string, unknown>>(
  id: string,
  data: T,
  updatedAt = new Date(),
) {
  return {
    id: `${id}-entity`,
    entity_id: id,
    entity_type: "demo",
    version: "1",
    data,
    updated_at: updatedAt,
    created_at: updatedAt,
  };
}

function createDocument(
  mailbox: DemoMailbox,
  input: {
    messageId: string;
    attachmentId: string;
    filename: string;
    mimeType: string;
    category: string;
    sender: string;
    subject: string;
    receivedAt: Date;
    text: string;
    bytes: Buffer;
    pinned?: boolean;
  },
): DemoDocument {
  return {
    tenantId: mailbox.account.tenantId,
    accountId: mailbox.account.id,
    accountEmail: mailbox.account.email,
    messageId: input.messageId,
    attachmentId: input.attachmentId,
    filename: input.filename,
    mimeType: input.mimeType,
    category: input.category,
    sizeBytes: input.bytes.length,
    contentHash: hashBytes(input.bytes),
    receivedAt: input.receivedAt,
    sender: input.sender,
    subject: input.subject,
    pinned: input.pinned ?? false,
    pinnedAt: input.pinned ? new Date() : null,
    text: input.text,
    bytes: input.bytes,
  };
}

type GeneratedMessageSeed = {
  from: string;
  subject: string;
  snippet: string;
  body?: string;
  labelIds?: string[];
};

const PRODUCT_MESSAGE_SEEDS: GeneratedMessageSeed[] = [
  {
    from: "Maya Patel <maya@acme.example>",
    subject: "Customer interview notes",
    snippet:
      "Three teams asked for faster inbox triage and fewer context switches.",
  },
  {
    from: "Razorpay <support@razorpay.example>",
    subject: "Subscription test mode webhook summary",
    snippet:
      "The last sandbox event was delivered successfully with a 200 response.",
  },
  {
    from: "Varun Mehta <varun@acme.example>",
    subject: "Pilot rollout checklist",
    snippet:
      "Can you confirm the invite copy, success metric, and owner list today?",
    labelIds: ["INBOX", "UNREAD", "IMPORTANT"],
  },
  {
    from: "Sentry <alerts@sentry.example>",
    subject: "Resolved: OAuth callback spike",
    snippet:
      "The issue is resolved and error volume is back under the alert threshold.",
  },
  {
    from: "Calendar Team <calendar@google.example>",
    subject: "Room booking policy update",
    snippet: "Meeting rooms now require a named owner for recurring events.",
  },
  {
    from: "Nisha Rao <nisha@design.example>",
    subject: "Agent confirmation copy",
    snippet:
      "I tightened the language for mocked tool calls and real Google actions.",
    labelIds: ["INBOX", "STARRED"],
  },
  {
    from: "HackerRank <noreply@hackerrank.example>",
    subject: "Hackathon judging window",
    snippet: "The judges can start reviewing demos after the opening briefing.",
  },
  {
    from: "Linear <notifications@linear.example>",
    subject: "HEL-142 moved to Done",
    snippet:
      "Demo auth, mocked Gmail, and mocked Calendar are marked complete.",
  },
  {
    from: "Figma <notifications@figma.example>",
    subject: "Comment on command palette frame",
    snippet:
      "The toolbar spacing looks correct after the latest component pass.",
  },
  {
    from: "Aarav Shah <aarav@acme.example>",
    subject: "Re: command shortcuts",
    snippet:
      "J/K browse feels good. Can we show the shortcut hint in the empty state?",
  },
  {
    from: "GitHub <notifications@github.com>",
    subject: "Dependabot alert dismissed",
    snippet: "The dependency alert was closed after the version bump landed.",
    labelIds: ["CATEGORY_UPDATES"],
  },
  {
    from: "Launch Weekly <news@launchweekly.example>",
    subject: "Inbox zero case study",
    snippet:
      "A short breakdown of keyboard-first workflows and response time gains.",
  },
  {
    from: "Priya Nair <priya@acme.example>",
    subject: "Demo walkthrough feedback",
    snippet:
      "The flow is clear. Please make sure the first sync veil still appears.",
    labelIds: ["INBOX", "UNREAD"],
  },
  {
    from: "Google Cloud <billing@cloud.example>",
    subject: "Budget alert: 50% threshold",
    snippet: "Your monthly forecast remains below the configured budget.",
  },
  {
    from: "Support Queue <support@acme.example>",
    subject: "VIP thread needs reply",
    snippet: "Customer asked whether calendar scheduling works from the agent.",
    labelIds: ["INBOX", "UNREAD", "IMPORTANT"],
  },
  {
    from: "Meet Recorder <recorder@meet.example>",
    subject: "Transcript ready: product sync",
    snippet: "The transcript and action items are ready for review.",
  },
  {
    from: "Security Team <security@acme.example>",
    subject: "Quarterly access review",
    snippet:
      "Please confirm which demo accounts should remain enabled after judging.",
  },
  {
    from: "Newsletter Ops <ops@newsletter.example>",
    subject: "Unsubscribe audit",
    snippet:
      "One-click unsubscribe headers are present on the latest campaign.",
    labelIds: ["INBOX", "STARRED"],
  },
  {
    from: "Stripe Docs <docs@stripe.example>",
    subject: "Sample invoice attached",
    snippet: "Use the sample invoice when testing the document search view.",
  },
  {
    from: "Helm Bot <bot@helm.example>",
    subject: "Daily command usage report",
    snippet:
      "Archive and reply actions were the top commands in yesterday's demo.",
  },
  {
    from: "Old Campaign <blast@old.example>",
    subject: "Last chance to claim credits",
    snippet: "Promotional message retained in spam for demo filtering.",
    labelIds: ["SPAM"],
  },
  {
    from: "Trash Test <trash@example.invalid>",
    subject: "Deleted draft copy",
    snippet: "This deleted item proves the Trash folder has seeded content.",
    labelIds: ["TRASH"],
  },
  {
    from: "Hackathon Judge <judge.demo@helm.test>",
    subject: "Re: pilot rollout checklist",
    snippet:
      "I will review the invite copy and success metric before the standup.",
    labelIds: ["SENT"],
  },
  {
    from: "Archive Bot <archive@helm.example>",
    subject: "Archived release thread",
    snippet: "This thread is out of the inbox but still appears in search.",
    labelIds: ["CATEGORY_UPDATES", "STARRED"],
  },
];

const OPS_MESSAGE_SEEDS: GeneratedMessageSeed[] = [
  {
    from: "Uptime Robot <alerts@uptime.example>",
    subject: "All monitors recovered",
    snippet: "API, web, and worker monitors are healthy after the deployment.",
  },
  {
    from: "Deploy Bot <deploy@helm.example>",
    subject: "Canary metrics stable",
    snippet: "Error rate and latency stayed within the promotion window.",
    labelIds: ["INBOX", "UNREAD", "IMPORTANT"],
  },
  {
    from: "Grafana <alerts@grafana.example>",
    subject: "p95 latency watch",
    snippet: "Mail search p95 is 142ms, below the current alert threshold.",
  },
  {
    from: "Cloudflare <notify@cloudflare.example>",
    subject: "Turnstile challenge analytics",
    snippet: "Challenge solve rate is normal for the public landing page.",
  },
  {
    from: "Docker Registry <noreply@ghcr.io>",
    subject: "Image scan completed",
    snippet: "The latest runner image has no critical vulnerabilities.",
  },
  {
    from: "Postgres <alerts@postgres.example>",
    subject: "Slow query digest",
    snippet:
      "No slow query exceeded the configured threshold in the last hour.",
  },
  {
    from: "Nginx <nginx@helm.example>",
    subject: "Upstream switched to green",
    snippet: "The reverse proxy now points to the healthy green slot.",
    labelIds: ["INBOX", "STARRED"],
  },
  {
    from: "PagerDuty <alerts@pagerduty.example>",
    subject: "Incident resolved: worker queue",
    snippet: "The queue backlog cleared after the retry window completed.",
  },
  {
    from: "Backups <backups@helm.example>",
    subject: "Nightly snapshot complete",
    snippet: "Application and database snapshots completed successfully.",
  },
  {
    from: "Cloud Billing <billing@cloud.example>",
    subject: "Forecast update",
    snippet:
      "Projected spend increased by $3 after the additional preview build.",
  },
  {
    from: "GitHub Actions <actions@github.com>",
    subject: "CI passed on main",
    snippet: "Typecheck, vitest, and production build completed successfully.",
  },
  {
    from: "Logtail <alerts@logs.example>",
    subject: "Noisy log pattern muted",
    snippet: "The repeated demo login info message is now sampled.",
    labelIds: ["CATEGORY_UPDATES"],
  },
  {
    from: "Ops Lead <opslead@helm.example>",
    subject: "Rollback drill notes",
    snippet: "Please keep the blue slot for one more judging cycle.",
    labelIds: ["INBOX", "UNREAD"],
  },
  {
    from: "Security Scanner <scanner@security.example>",
    subject: "Base image update available",
    snippet: "A patch release is available for the Debian base image.",
  },
  {
    from: "Winner Alerts <promo@invalid.example>",
    subject: "Claim your free Kubernetes cluster",
    snippet: "Demo spam message for the spam folder.",
    labelIds: ["SPAM"],
  },
  {
    from: "Cleanup Job <cleanup@helm.example>",
    subject: "Removed stale preview container",
    snippet:
      "The old preview container has been stopped and marked for deletion.",
    labelIds: ["TRASH"],
  },
  {
    from: "Ops Demo <ops.demo@helm.test>",
    subject: "Re: rollback drill notes",
    snippet: "Keeping blue warm until the next judge finishes the walkthrough.",
    labelIds: ["SENT"],
  },
  {
    from: "Archive Bot <archive@helm.example>",
    subject: "Retained deployment manifest",
    snippet: "The previous manifest is archived for audit lookup.",
    labelIds: ["CATEGORY_UPDATES", "STARRED"],
  },
];

const MOCK_MESSAGE_SEEDS: GeneratedMessageSeed[] = [
  {
    from: "Mock CRM <crm@mock.example>",
    subject: "New lead assigned",
    snippet: "A sample enterprise lead was assigned to this mock mailbox.",
  },
  {
    from: "Mock Calendar <calendar@mock.example>",
    subject: "Partner sync moved",
    snippet: "The partner sync has been moved to Friday morning.",
    labelIds: ["INBOX", "UNREAD"],
  },
  {
    from: "Mock Billing <billing@mock.example>",
    subject: "Invoice preview",
    snippet: "This seeded invoice preview is safe to search and archive.",
  },
  {
    from: "Mock Support <support@mock.example>",
    subject: "Escalation follow-up",
    snippet: "Customer asked for a concise status update before the demo.",
    labelIds: ["INBOX", "UNREAD", "IMPORTANT"],
  },
  {
    from: "Mock Docs <docs@mock.example>",
    subject: "Policy draft ready",
    snippet: "A sample policy draft is ready for document search testing.",
  },
  {
    from: "Mock Newsletter <news@mock.example>",
    subject: "Weekly product digest",
    snippet: "Demo newsletter with one-click unsubscribe metadata.",
  },
  {
    from: "Mock Alerts <alerts@mock.example>",
    subject: "SLA monitor recovered",
    snippet: "The sample SLA monitor recovered automatically.",
    labelIds: ["INBOX", "STARRED"],
  },
  {
    from: "Mock Promo <promo@mock.example>",
    subject: "Suspicious prize offer",
    snippet: "Seeded spam for folder and agent tests.",
    labelIds: ["SPAM"],
  },
  {
    from: "Mock Trash <trash@mock.example>",
    subject: "Discarded onboarding note",
    snippet: "Seeded trash item for folder navigation.",
    labelIds: ["TRASH"],
  },
  {
    from: "Mock Account <mock@helm.test>",
    subject: "Re: escalation follow-up",
    snippet: "Thanks, I will send the concise update after standup.",
    labelIds: ["SENT"],
  },
  {
    from: "Mock Archive <archive@mock.example>",
    subject: "Archived sample thread",
    snippet: "A searchable archived thread for the mock mailbox.",
    labelIds: ["CATEGORY_UPDATES"],
  },
  {
    from: "Mock Research <research@mock.example>",
    subject: "Competitive notes",
    snippet: "Notes on email clients, command palettes, and scheduling flows.",
  },
];

function defaultGeneratedLabels(index: number): string[] {
  if (index % 17 === 0) return ["TRASH"];
  if (index % 13 === 0) return ["SPAM"];
  if (index % 11 === 0) return ["SENT"];
  if (index % 7 === 0) return ["CATEGORY_UPDATES"];
  return [
    "INBOX",
    ...(index % 3 === 0 ? ["UNREAD"] : []),
    ...(index % 5 === 0 ? ["STARRED"] : []),
    ...(index % 4 === 0 ? ["IMPORTANT"] : []),
  ];
}

function mailboxPrefix(account: Account): string {
  if (account.isPrimary) return "demo";
  if (account.email === "ops.demo@helm.test") return "demo-ops";
  return (
    account.email.split("@")[0]?.replace(/[^a-z0-9]+/gi, "-") ?? "demo-mock"
  );
}

function addGeneratedMessages(
  mailbox: DemoMailbox,
  seeds: GeneratedMessageSeed[],
): void {
  const prefix = mailboxPrefix(mailbox.account);
  seeds.forEach((seed, index) => {
    const labelIds = seed.labelIds ?? defaultGeneratedLabels(index + 1);
    const sent = labelIds.includes("SENT");
    const id = `${prefix}-bulk-${index + 1}`;
    const day = Math.floor(index / 3);
    const hour = sent ? 16 : 8 + (index % 9);
    const minute = (7 + index * 11) % 60;
    mailbox.messages.push({
      id,
      threadId: `${prefix}-bulk-thread-${index + 1}`,
      from: sent
        ? `${mailbox.account.label ?? "Demo User"} <${mailbox.account.email}>`
        : seed.from,
      to: sent ? seed.from : mailbox.account.email,
      subject: seed.subject,
      snippet: seed.snippet,
      body:
        seed.body ??
        `${seed.snippet} This is seeded hackathon demo mail, so every action here is mocked and safe to try.`,
      internalDate: daysAgo(day, hour, minute),
      labelIds,
      messageIdHeader: `<${id}@helm.test>`,
      ...(seed.subject.toLowerCase().includes("newsletter") ||
      seed.subject.toLowerCase().includes("digest")
        ? {
            listUnsubscribe:
              "<https://example.com/unsubscribe/mock>, <mailto:unsubscribe@mock.example?subject=unsubscribe>",
            listUnsubscribePost: "List-Unsubscribe=One-Click",
          }
        : {}),
    });
  });
}

function seedMailbox(account: Account): DemoMailbox {
  const isPrimary = account.isPrimary;
  const isOps = account.email === "ops.demo@helm.test";
  const prefix = mailboxPrefix(account);
  const mailbox: DemoMailbox = {
    account,
    messages: [],
    drafts: [],
    events: [],
    documents: [],
    counters: { message: 100, draft: 10, event: 20 },
  };

  if (isPrimary) {
    mailbox.messages.push(
      {
        id: "demo-m-roadmap",
        threadId: "demo-t-roadmap",
        from: "Priya Nair <priya@acme.example>",
        to: account.email,
        subject: "Q3 roadmap review",
        snippet:
          "Can we move the Q3 roadmap review to Thursday at 2pm? I added the launch checklist.",
        body: "Can we move the Q3 roadmap review to Thursday at 2pm? I added the launch checklist and the top risks. Please confirm whether the invite should include the platform leads.",
        internalDate: daysAgo(0, 9, 24),
        labelIds: ["INBOX", "UNREAD", "IMPORTANT"],
        messageIdHeader: "<demo-m-roadmap@helm.test>",
      },
      {
        id: "demo-m-github",
        threadId: "demo-t-github",
        from: "GitHub <notifications@github.com>",
        to: account.email,
        subject: "PR #214 approved and merged",
        snippet:
          "Blue-green deployment checks passed and the reviewer approved the switch.",
        body: "PR #214 has been approved and merged. Blue-green deployment checks passed, the health probe stayed green, and the rollback note is attached.",
        internalDate: daysAgo(0, 9, 2),
        labelIds: ["INBOX", "UNREAD"],
        messageIdHeader: "<demo-m-github@helm.test>",
      },
      {
        id: "demo-m-newsletter",
        threadId: "demo-t-newsletter",
        from: "Launch Weekly <news@launchweekly.example>",
        to: account.email,
        subject: "Five launch metrics to review",
        snippet:
          "This week's launch newsletter includes activation, churn and support response benchmarks.",
        body: "This week's launch newsletter includes activation, churn and support response benchmarks. If this is no longer useful, you can unsubscribe with one click.",
        internalDate: daysAgo(1, 15, 20),
        labelIds: ["INBOX"],
        messageIdHeader: "<demo-m-newsletter@helm.test>",
        listUnsubscribe:
          "<https://example.com/unsubscribe/demo>, <mailto:unsubscribe@launchweekly.example?subject=unsubscribe>",
        listUnsubscribePost: "List-Unsubscribe=One-Click",
      },
      {
        id: "demo-m-design",
        threadId: "demo-t-design",
        from: "Ana Souza <ana@design.example>",
        to: account.email,
        subject: "Design tokens handoff",
        snippet:
          "The updated color, typography and spacing tokens are ready for implementation.",
        body: "The updated color, typography and spacing tokens are ready for implementation. I attached the handoff notes and highlighted the spacing changes for the mail list.",
        internalDate: daysAgo(2, 11, 10),
        labelIds: ["INBOX", "STARRED"],
        messageIdHeader: "<demo-m-design@helm.test>",
      },
      {
        id: "demo-m-archived",
        threadId: "demo-t-archived",
        from: "Linear <notifications@linear.example>",
        to: account.email,
        subject: "Cycle 12 starts Monday",
        snippet: "The next cycle is planned and ready.",
        body: "The next cycle is planned and ready. Inbox zero is still on track.",
        internalDate: daysAgo(3, 8, 30),
        labelIds: ["CATEGORY_UPDATES"],
        messageIdHeader: "<demo-m-archived@helm.test>",
      },
      {
        id: "demo-m-sent",
        threadId: "demo-t-sent",
        from: `Hackathon Judge <${account.email}>`,
        to: "priya@acme.example",
        subject: "Re: Q3 roadmap review",
        snippet: "Thursday at 2pm works for me.",
        body: "Thursday at 2pm works for me. I will bring the launch checklist.",
        internalDate: daysAgo(0, 10, 0),
        labelIds: ["SENT"],
        messageIdHeader: "<demo-m-sent@helm.test>",
      },
    );
    mailbox.documents.push(
      createDocument(mailbox, {
        messageId: "demo-m-roadmap",
        attachmentId: "demo-a-launch-checklist",
        filename: "launch-checklist.txt",
        mimeType: "text/plain",
        category: "other",
        sender: "Priya Nair",
        subject: "Q3 roadmap review",
        receivedAt: new Date(Number(daysAgo(0, 9, 24))),
        text: "Launch checklist: confirm rollout owner, verify blue-green health checks, prepare rollback message, and schedule a 30 minute readiness review.",
        bytes: textDocBytes(
          "Launch checklist",
          "Confirm rollout owner, verify blue-green health checks, prepare rollback message, and schedule a 30 minute readiness review.",
        ),
        pinned: true,
      }),
      createDocument(mailbox, {
        messageId: "demo-m-design",
        attachmentId: "demo-a-token-notes",
        filename: "design-token-notes.txt",
        mimeType: "text/plain",
        category: "doc",
        sender: "Ana Souza",
        subject: "Design tokens handoff",
        receivedAt: new Date(Number(daysAgo(2, 11, 10))),
        text: "Design token notes: reduce panel border contrast, keep cards at 6px radius, and use accent blue only for active states and primary actions.",
        bytes: textDocBytes(
          "Design token notes",
          "Reduce panel border contrast, keep cards at 6px radius, and use accent blue only for active states and primary actions.",
        ),
      }),
      createDocument(mailbox, {
        messageId: "demo-m-github",
        attachmentId: "demo-a-rollout-pixel",
        filename: "rollout-status.png",
        mimeType: "image/png",
        category: "image",
        sender: "GitHub",
        subject: "PR #214 approved and merged",
        receivedAt: new Date(Number(daysAgo(0, 9, 2))),
        text: "A tiny demo image attachment representing the successful rollout status.",
        bytes: pngBytes(),
      }),
    );
  } else if (isOps) {
    mailbox.messages.push(
      {
        id: "demo-ops-m-deploy",
        threadId: "demo-ops-t-deploy",
        from: "Deploy Bot <deploy@helm.example>",
        to: account.email,
        subject: "Blue-green switch completed",
        snippet:
          "Green is serving 100% of traffic. Blue is retained for rollback.",
        body: "Green is serving 100% of traffic. Blue is retained for rollback and the health endpoint has stayed below 180ms p95.",
        internalDate: daysAgo(0, 8, 55),
        labelIds: ["INBOX", "UNREAD"],
        messageIdHeader: "<demo-ops-m-deploy@helm.test>",
      },
      {
        id: "demo-ops-m-invoice",
        threadId: "demo-ops-t-invoice",
        from: "Cloud Billing <billing@cloud.example>",
        to: account.email,
        subject: "June usage estimate",
        snippet: "Projected spend is under the hackathon budget.",
        body: "Projected spend is under the hackathon budget. Current forecast is $41.",
        internalDate: daysAgo(1, 17, 12),
        labelIds: ["INBOX"],
        messageIdHeader: "<demo-ops-m-invoice@helm.test>",
      },
      {
        id: "demo-ops-m-spam",
        threadId: "demo-ops-t-spam",
        from: "Winner Alerts <promo@invalid.example>",
        to: account.email,
        subject: "You won a free server",
        snippet: "Claim a server by entering your password.",
        body: "Claim a server by entering your password. This is demo spam.",
        internalDate: daysAgo(5, 7, 35),
        labelIds: ["SPAM"],
        messageIdHeader: "<demo-ops-m-spam@helm.test>",
      },
    );
    mailbox.documents.push(
      createDocument(mailbox, {
        messageId: "demo-ops-m-deploy",
        attachmentId: "demo-a-deploy-notes",
        filename: "deploy-notes.txt",
        mimeType: "text/plain",
        category: "other",
        sender: "Deploy Bot",
        subject: "Blue-green switch completed",
        receivedAt: new Date(Number(daysAgo(0, 8, 55))),
        text: "Deploy notes: green target group is active, blue target group retained, switch verified at 08:55, rollback command documented.",
        bytes: textDocBytes(
          "Deploy notes",
          "Green target group is active, blue target group retained, switch verified at 08:55, rollback command documented.",
        ),
      }),
    );
  } else {
    mailbox.messages.push({
      id: `${prefix}-m-ready`,
      threadId: `${prefix}-t-ready`,
      from: "Mock Account Setup <setup@mock.example>",
      to: account.email,
      subject: "Mock mailbox ready",
      snippet:
        "This extra demo mailbox is seeded with safe mock mail for judges.",
      body: "This extra demo mailbox is seeded with safe mock mail for judges. You can search it, archive it, draft replies, and ask the agent to act on it.",
      internalDate: daysAgo(0, 9, 35),
      labelIds: ["INBOX", "UNREAD", "IMPORTANT"],
      messageIdHeader: `<${prefix}-m-ready@helm.test>`,
    });
    mailbox.documents.push(
      createDocument(mailbox, {
        messageId: `${prefix}-m-ready`,
        attachmentId: `${prefix}-a-readme`,
        filename: "mock-mailbox-readme.txt",
        mimeType: "text/plain",
        category: "doc",
        sender: "Mock Account Setup",
        subject: "Mock mailbox ready",
        receivedAt: new Date(Number(daysAgo(0, 9, 35))),
        text: "Mock mailbox readme: this account exists only in the hackathon demo and every Gmail or Calendar action is simulated.",
        bytes: textDocBytes(
          "Mock mailbox readme",
          "This account exists only in the hackathon demo and every Gmail or Calendar action is simulated.",
        ),
      }),
    );
  }

  addGeneratedMessages(
    mailbox,
    isPrimary
      ? PRODUCT_MESSAGE_SEEDS
      : isOps
        ? OPS_MESSAGE_SEEDS
        : MOCK_MESSAGE_SEEDS,
  );

  mailbox.drafts.push({
    id: `${prefix}-draft-1`,
    messageId: `${prefix}-draft-message-1`,
    raw: Buffer.from(
      [
        `To: ${
          isPrimary
            ? "priya@acme.example"
            : isOps
              ? "opslead@helm.example"
              : "support@mock.example"
        }`,
        `Subject: Re: ${
          isPrimary
            ? "Q3 roadmap review"
            : isOps
              ? "rollback drill notes"
              : "escalation follow-up"
        }`,
        "Content-Type: text/plain; charset=utf-8",
        "MIME-Version: 1.0",
        "",
        isPrimary
          ? "Thursday at 2pm works for me. I can review the launch checklist before then."
          : isOps
            ? "Keeping blue warm until the next judge finishes the walkthrough."
            : "I will send the concise update after standup.",
      ].join("\r\n"),
      "utf8",
    ).toString("base64url"),
    internalDate: daysAgo(0, 10, 10),
  });

  mailbox.events.push(
    {
      id: `${prefix}-event-standup`,
      summary: isPrimary
        ? "Product standup"
        : isOps
          ? "Deploy watch"
          : "Mock account standup",
      description: isPrimary
        ? "Daily product check-in."
        : isOps
          ? "Monitor green deployment metrics."
          : "Review seeded mock account activity.",
      location: isPrimary ? "Meet" : isOps ? "Ops room" : "Demo room",
      status: "confirmed",
      start: { dateTime: isoDayOffset(0, 10, 30) },
      end: { dateTime: isoDayOffset(0, 11, 0) },
      attendees: [
        {
          email: isPrimary
            ? "priya@acme.example"
            : isOps
              ? "deploy@helm.example"
              : "support@mock.example",
        },
      ],
      htmlLink: "https://calendar.google.com/calendar/event?eid=demo",
      createdAt: new Date(),
    },
    {
      id: `${prefix}-event-review`,
      summary: isPrimary
        ? "Q3 roadmap review"
        : isOps
          ? "Cost review"
          : "Mock partner sync",
      description: isPrimary
        ? "Review Q3 roadmap and launch risks."
        : isOps
          ? "Review projected spend and alerts."
          : "Demo calendar item for the mock mailbox.",
      location: "Google Meet",
      status: "confirmed",
      start: { dateTime: isoDayOffset(1, 14, 0) },
      end: { dateTime: isoDayOffset(1, 14, 30) },
      attendees: [{ email: "priya@acme.example" }],
      htmlLink: "https://calendar.google.com/calendar/event?eid=demo-review",
      createdAt: new Date(),
    },
    {
      id: `${prefix}-event-ship`,
      summary: isPrimary
        ? "Ship notes"
        : isOps
          ? "Maintenance window"
          : "Mock follow-up window",
      description: "Demo all-day calendar item.",
      status: "confirmed",
      start: { date: dateOnlyOffset(2) },
      end: { date: dateOnlyOffset(3) },
      attendees: [],
      htmlLink: "https://calendar.google.com/calendar/event?eid=demo-all-day",
      createdAt: new Date(),
    },
  );

  return mailbox;
}

function storeForTenant(tenantId: string): DemoMailbox {
  const existing = stores.get(tenantId);
  if (existing) return existing;
  const account = demoAccountForTenant(tenantId);
  if (!account) throw new Error("unknown demo tenant");
  const seeded = seedMailbox(account);
  stores.set(tenantId, seeded);
  return seeded;
}

function messageEntity(message: DemoMessage) {
  return entity(message.id, {
    threadId: message.threadId,
    snippet: message.snippet,
    subject: message.subject,
    from: message.from,
    to: message.to,
    body: message.body,
    internalDate: message.internalDate,
    labelIds: message.labelIds,
    createdAt: new Date(Number(message.internalDate)),
  });
}

function draftEntity(draft: DemoDraft) {
  return entity(draft.id, {
    messageId: draft.messageId,
    createdAt: new Date(Number(draft.internalDate)),
  });
}

function eventEntity(event: DemoEvent) {
  return entity(event.id, {
    ...event,
    createdAt: event.createdAt ?? new Date(),
  });
}

function filterData<T extends { data: Record<string, unknown> }>(
  rows: T[],
  data?: Record<string, unknown>,
): T[] {
  if (!data) return rows;
  return rows.filter((row) =>
    Object.entries(data).every(([key, condition]) => {
      const value = row.data[key];
      if (
        condition &&
        typeof condition === "object" &&
        "contains" in condition
      ) {
        const hay =
          typeof value === "string" ||
          typeof value === "number" ||
          typeof value === "boolean"
            ? String(value)
            : "";
        const needle =
          typeof condition.contains === "string" ||
          typeof condition.contains === "number" ||
          typeof condition.contains === "boolean"
            ? String(condition.contains)
            : "";
        return hay.toLowerCase().includes(needle.toLowerCase());
      }
      return value === condition;
    }),
  );
}

function parseRaw(raw: string): {
  to: string;
  subject: string;
  body: string;
} {
  const decoded = decodeBase64Url(raw);
  const sep = decoded.includes("\r\n\r\n") ? "\r\n\r\n" : "\n\n";
  const idx = decoded.indexOf(sep);
  const head = idx >= 0 ? decoded.slice(0, idx) : decoded;
  const body = idx >= 0 ? decoded.slice(idx + sep.length) : "";
  const header = (name: string) => {
    const found = head
      .split(/\r?\n/)
      .find((line) => line.toLowerCase().startsWith(`${name.toLowerCase()}:`));
    return found ? found.slice(found.indexOf(":") + 1).trim() : "";
  };
  return { to: header("to"), subject: header("subject"), body };
}

function addSentMessage(mailbox: DemoMailbox, raw: string, threadId?: string) {
  mailbox.counters.message += 1;
  const parsed = parseRaw(raw);
  const id = `demo-sent-${mailbox.counters.message}`;
  const now = String(nowMs());
  const message: DemoMessage = {
    id,
    threadId: threadId ?? `demo-thread-${mailbox.counters.message}`,
    from: `${mailbox.account.label ?? "Demo User"} <${mailbox.account.email}>`,
    to: parsed.to,
    subject: parsed.subject.trim() ? parsed.subject : "(no subject)",
    snippet: parsed.body.slice(0, 160),
    body: parsed.body,
    internalDate: now,
    labelIds: ["SENT"],
    messageIdHeader: `<${id}@helm.test>`,
  };
  mailbox.messages.unshift(message);
  return message;
}

function normalizeEvent(input: {
  id?: string;
  summary?: string;
  description?: string;
  location?: string;
  status?: string;
  start?: DemoEvent["start"];
  end?: DemoEvent["end"];
  attendees?: DemoEvent["attendees"];
  htmlLink?: string;
}): DemoEvent {
  return {
    id: input.id ?? "",
    summary: input.summary ?? "",
    description: input.description ?? "",
    location: input.location ?? "",
    status: input.status ?? "confirmed",
    start: input.start,
    end: input.end,
    attendees: input.attendees ?? [],
    htmlLink:
      input.htmlLink ?? "https://calendar.google.com/calendar/event?eid=demo",
    createdAt: new Date(),
  };
}

export function demoClientForTenant(tenantId: string) {
  const mailbox = storeForTenant(tenantId);

  const gmail = {
    db: {
      messages: {
        list: async ({
          limit = 50,
          offset = 0,
        }: { limit?: number; offset?: number } = {}) =>
          mailbox.messages
            .map(messageEntity)
            .sort(
              (a, b) =>
                Number(b.data.internalDate ?? 0) -
                Number(a.data.internalDate ?? 0),
            )
            .slice(offset, offset + limit),
        search: async ({
          data,
          limit = 50,
          offset = 0,
        }: {
          data?: Record<string, unknown>;
          limit?: number;
          offset?: number;
        }) =>
          filterData(
            mailbox.messages
              .map(messageEntity)
              .sort(
                (a, b) =>
                  Number(b.data.internalDate ?? 0) -
                  Number(a.data.internalDate ?? 0),
              ),
            data,
          ).slice(offset, offset + limit),
      },
      drafts: {
        list: async ({
          limit = 50,
          offset = 0,
        }: { limit?: number; offset?: number } = {}) =>
          mailbox.drafts.map(draftEntity).slice(offset, offset + limit),
      },
    },
    api: {
      messages: {
        list: async ({
          maxResults = 50,
          pageToken,
          labelIds,
          includeSpamTrash,
        }: {
          maxResults?: number;
          pageToken?: string;
          labelIds?: string[];
          includeSpamTrash?: boolean;
        } = {}) => {
          const offset = pageToken ? Number(pageToken) || 0 : 0;
          const filtered = mailbox.messages.filter((m) => {
            if (
              labelIds?.length &&
              !labelIds.some((l) => m.labelIds.includes(l))
            ) {
              return false;
            }
            if (
              !includeSpamTrash &&
              (m.labelIds.includes("SPAM") || m.labelIds.includes("TRASH"))
            ) {
              return false;
            }
            return true;
          });
          const page = filtered.slice(offset, offset + maxResults);
          const next =
            offset + maxResults < filtered.length
              ? String(offset + maxResults)
              : undefined;
          return {
            messages: page.map((m) => ({ id: m.id, threadId: m.threadId })),
            nextPageToken: next,
          };
        },
        get: async ({ id }: { id: string; format?: string }) => {
          const message = mailbox.messages.find((m) => m.id === id);
          if (!message) throw new Error("message not found");
          return {
            id: message.id,
            threadId: message.threadId,
            labelIds: message.labelIds,
            snippet: message.snippet,
            internalDate: message.internalDate,
            payload: payloadFor(message),
          };
        },
        modify: async ({
          id,
          addLabelIds = [],
          removeLabelIds = [],
        }: {
          id: string;
          addLabelIds?: string[];
          removeLabelIds?: string[];
        }) => {
          const message = mailbox.messages.find((m) => m.id === id);
          if (!message) throw new Error("message not found");
          message.labelIds = Array.from(
            new Set([
              ...message.labelIds.filter(
                (label) => !removeLabelIds.includes(label),
              ),
              ...addLabelIds,
            ]),
          );
          return { id: message.id, labelIds: message.labelIds };
        },
        batchModify: async ({
          ids,
          addLabelIds = [],
          removeLabelIds = [],
        }: {
          ids: string[];
          addLabelIds?: string[];
          removeLabelIds?: string[];
        }) => {
          for (const id of ids) {
            await gmail.api.messages.modify({
              id,
              addLabelIds,
              removeLabelIds,
            });
          }
          return null;
        },
        trash: async ({ id }: { id: string }) =>
          gmail.api.messages.modify({
            id,
            addLabelIds: ["TRASH"],
            removeLabelIds: ["INBOX", "SPAM"],
          }),
        untrash: async ({ id }: { id: string }) =>
          gmail.api.messages.modify({
            id,
            addLabelIds: ["INBOX"],
            removeLabelIds: ["TRASH"],
          }),
        delete: async ({ id }: { id: string }) => {
          const index = mailbox.messages.findIndex((m) => m.id === id);
          if (index >= 0) mailbox.messages.splice(index, 1);
          return null;
        },
        send: async ({ raw, threadId }: { raw: string; threadId?: string }) => {
          const message = addSentMessage(mailbox, raw, threadId);
          return { id: message.id, threadId: message.threadId };
        },
      },
      threads: {
        get: async ({ id }: { id: string; format?: string }) => {
          const messages = mailbox.messages
            .filter((m) => m.threadId === id)
            .sort((a, b) => Number(a.internalDate) - Number(b.internalDate));
          return {
            id,
            messages: messages.map((message) => ({
              id: message.id,
              threadId: message.threadId,
              labelIds: message.labelIds,
              snippet: message.snippet,
              internalDate: message.internalDate,
              payload: payloadFor(message),
            })),
          };
        },
      },
      drafts: {
        list: async () => ({
          drafts: mailbox.drafts.map((d) => ({
            id: d.id,
            message: { id: d.messageId },
          })),
        }),
        get: async ({ id }: { id: string; format?: string }) => {
          const draft = mailbox.drafts.find((d) => d.id === id);
          if (!draft) throw new Error("draft not found");
          const parsed = parseRaw(draft.raw);
          return {
            id: draft.id,
            message: {
              id: draft.messageId,
              payload: {
                mimeType: "text/plain",
                headers: [
                  { name: "To", value: parsed.to },
                  { name: "Subject", value: parsed.subject },
                ],
                body: {
                  data: Buffer.from(parsed.body, "utf8").toString("base64url"),
                },
              },
            },
          };
        },
        create: async ({
          draft,
        }: {
          draft: { message?: { raw?: string; threadId?: string } };
        }) => {
          mailbox.counters.draft += 1;
          const id = `demo-draft-${mailbox.counters.draft}`;
          const messageId = `demo-draft-message-${mailbox.counters.draft}`;
          mailbox.drafts.unshift({
            id,
            messageId,
            raw: draft.message?.raw ?? "",
            internalDate: String(nowMs()),
          });
          return { id, message: { id: messageId } };
        },
        update: async ({
          id,
          draft,
        }: {
          id: string;
          draft: { message?: { raw?: string } };
        }) => {
          const existing = mailbox.drafts.find((d) => d.id === id);
          if (!existing) throw new Error("draft not found");
          existing.raw = draft.message?.raw ?? existing.raw;
          return { id: existing.id, message: { id: existing.messageId } };
        },
        send: async ({ id }: { id: string }) => {
          const index = mailbox.drafts.findIndex((d) => d.id === id);
          if (index < 0) throw new Error("draft not found");
          const [draft] = mailbox.drafts.splice(index, 1);
          const message = addSentMessage(mailbox, draft!.raw);
          return { id: message.id, threadId: message.threadId };
        },
        delete: async ({ id }: { id: string }) => {
          const index = mailbox.drafts.findIndex((d) => d.id === id);
          if (index >= 0) mailbox.drafts.splice(index, 1);
          return null;
        },
      },
      labels: {
        list: async () => ({
          labels: ["INBOX", "UNREAD", "STARRED", "TRASH", "SPAM", "SENT"].map(
            (id) => ({
              id,
              name: id,
            }),
          ),
        }),
      },
    },
  };

  const googlecalendar = {
    db: {
      events: {
        list: async ({
          limit = 200,
          offset = 0,
        }: { limit?: number; offset?: number } = {}) =>
          mailbox.events.map(eventEntity).slice(offset, offset + limit),
        search: async ({
          data,
          limit = 200,
          offset = 0,
        }: {
          data?: Record<string, unknown>;
          limit?: number;
          offset?: number;
        }) =>
          filterData(mailbox.events.map(eventEntity), data).slice(
            offset,
            offset + limit,
          ),
      },
    },
    api: {
      events: {
        getMany: async ({
          timeMin,
          timeMax,
          maxResults = 100,
        }: {
          timeMin?: string;
          timeMax?: string;
          maxResults?: number;
        } = {}) => {
          const min = timeMin ? Date.parse(timeMin) : Number.NEGATIVE_INFINITY;
          const max = timeMax ? Date.parse(timeMax) : Number.POSITIVE_INFINITY;
          const items = mailbox.events
            .filter((event) => {
              const raw = event.start?.dateTime ?? event.start?.date ?? "";
              const ts = Date.parse(raw);
              return Number.isNaN(ts) || (ts >= min && ts < max);
            })
            .slice(0, maxResults);
          return { items };
        },
        create: async ({
          event,
        }: {
          calendarId?: string;
          sendUpdates?: string;
          event: Omit<DemoEvent, "id">;
        }) => {
          mailbox.counters.event += 1;
          const id = `demo-event-${mailbox.counters.event}`;
          const created = normalizeEvent({
            ...event,
            id,
            htmlLink: `https://calendar.google.com/calendar/event?eid=${id}`,
          });
          mailbox.events.push(created);
          return created;
        },
        update: async ({
          id,
          event,
        }: {
          calendarId?: string;
          id: string;
          sendUpdates?: string;
          event: Omit<DemoEvent, "id">;
        }) => {
          const existing = mailbox.events.find((e) => e.id === id);
          if (!existing) throw new Error("event not found");
          Object.assign(existing, normalizeEvent({ ...event, id }));
          return existing;
        },
        delete: async ({
          id,
        }: {
          calendarId?: string;
          id: string;
          sendUpdates?: string;
        }) => {
          const index = mailbox.events.findIndex((e) => e.id === id);
          if (index >= 0) mailbox.events.splice(index, 1);
          return null;
        },
      },
    },
  };

  return { gmail, googlecalendar };
}

function docsForClients(accountIds: Set<string>): DemoDocument[] {
  return Array.from(stores.values())
    .flatMap((store) => store.documents)
    .filter((doc) => accountIds.has(doc.accountId));
}

export function demoDocumentsForAccounts(
  accounts: { accountId: string }[],
  opts: {
    category?: string;
    query?: string;
    limit?: number;
    offset?: number;
  } = {},
): { items: DemoDocument[]; hasMore: boolean } {
  const accountIds = new Set(accounts.map((a) => a.accountId));
  let docs = docsForClients(accountIds);
  if (opts.category && opts.category !== "all") {
    docs = docs.filter((doc) => doc.category === opts.category);
  }
  if (opts.query?.trim()) {
    const q = opts.query.trim().toLowerCase();
    docs = docs.filter(
      (doc) =>
        doc.filename.toLowerCase().includes(q) ||
        doc.subject.toLowerCase().includes(q) ||
        doc.sender.toLowerCase().includes(q) ||
        doc.text.toLowerCase().includes(q),
    );
  }
  docs = docs.sort(
    (a, b) =>
      Number(b.pinned) - Number(a.pinned) ||
      (b.pinnedAt?.getTime() ?? 0) - (a.pinnedAt?.getTime() ?? 0) ||
      b.receivedAt.getTime() - a.receivedAt.getTime(),
  );
  const limit = opts.limit ?? 60;
  const offset = opts.offset ?? 0;
  return {
    items: docs.slice(offset, offset + limit),
    hasMore: docs.length > offset + limit,
  };
}

export function demoDocumentFacets(accounts: { accountId: string }[]) {
  const accountIds = new Set(accounts.map((a) => a.accountId));
  const counts: Record<string, number> = {};
  let total = 0;
  for (const doc of docsForClients(accountIds)) {
    counts[doc.category] = (counts[doc.category] ?? 0) + 1;
    total += 1;
  }
  return { counts, total };
}

export function findDemoDocument(
  tenantId: string,
  messageId: string,
  attachmentId: string,
): DemoDocument | null {
  const store =
    stores.get(tenantId) ??
    (isDemoTenant(tenantId) ? storeForTenant(tenantId) : null);
  return (
    store?.documents.find(
      (doc) => doc.messageId === messageId && doc.attachmentId === attachmentId,
    ) ?? null
  );
}

export function setDemoDocumentPin(
  tenantId: string,
  messageId: string,
  attachmentId: string,
  pinned: boolean,
): boolean {
  const doc = findDemoDocument(tenantId, messageId, attachmentId);
  if (!doc) return false;
  doc.pinned = pinned;
  doc.pinnedAt = pinned ? new Date() : null;
  return true;
}
