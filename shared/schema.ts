// Shared, validated shapes for RELAY. The Worker validates every inbound
// payload with these; the client and the research routine use the same types.
import { z } from 'zod';
import { CATEGORY_IDS } from './categories.ts';

const httpsUrl = z
  .string()
  .trim()
  .max(2048)
  .url()
  .refine((u) => /^https?:\/\//i.test(u), 'must be an http(s) URL');

const isoDateTime = z.string().datetime({ offset: true });
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
const shortText = (max: number) => z.string().trim().min(1).max(max);

export const CategoryId = z.enum(CATEGORY_IDS);
export type CategoryId = z.infer<typeof CategoryId>;

/** Where an item came from. Fixtures never mix with genuine research. */
export const Origin = z.enum(['research', 'feed', 'seed', 'fixture']);
export type Origin = z.infer<typeof Origin>;

/** Release status. Rumours are kept apart from verified releases. */
export const ReleaseStatus = z.enum(['released', 'preview', 'announced', 'rumor', 'unverified']);
export type ReleaseStatus = z.infer<typeof ReleaseStatus>;

export const Pricing = z.enum(['free', 'open-source', 'freemium', 'paid', 'unknown']);
export type Pricing = z.infer<typeof Pricing>;

export const SourceKind = z.enum([
  'official', 'developer-blog', 'github', 'huggingface', 'paper', 'docs',
  'demo', 'x', 'youtube', 'reddit', 'publication', 'community',
]);
export type SourceKind = z.infer<typeof SourceKind>;

/** primary = vendor/maintainer; established = credible specialist press;
 *  community = forums/social; unknown = not yet classified. */
export const Reliability = z.enum(['primary', 'established', 'community', 'unknown']);
export type Reliability = z.infer<typeof Reliability>;

export const SourceRef = z.object({
  url: httpsUrl,
  title: shortText(300),
  kind: SourceKind,
  reliability: Reliability.default('unknown'),
});
export type SourceRef = z.infer<typeof SourceRef>;

export const Hardware = z.object({
  /** Plain statement, e.g. "~10 GB VRAM at Q4". */
  summary: shortText(400),
  /** True when the figure is an estimate rather than a published requirement. */
  estimate: z.boolean(),
  /** Fit for the owner's RTX 5070 Ti 16 GB: yes / tight / no / unknown. */
  fitsOwnerGpu: z.enum(['yes', 'tight', 'no', 'unknown']).default('unknown'),
  vramGb: z.number().min(0).max(1024).nullable().default(null),
});
export type Hardware = z.infer<typeof Hardware>;

/** One researched article as submitted by the daily research task. */
export const ResearchItem = z.object({
  title: shortText(220),
  canonicalUrl: httpsUrl,
  categories: z.array(CategoryId).min(1).max(4),
  publishedAt: isoDateTime.nullable(),
  /** True only when the date was read from the original source. */
  dateVerified: z.boolean(),
  status: ReleaseStatus,
  whatChanged: shortText(1200),
  whyItMatters: shortText(1200),
  practical: z.array(shortText(300)).max(5).default([]),
  tryThis: shortText(400).nullable().default(null),
  hardware: Hardware.nullable().default(null),
  pricing: Pricing.default('unknown'),
  runsLocally: z.boolean().nullable().default(null),
  sources: z.array(SourceRef).min(1).max(8),
  demos: z.array(SourceRef).max(5).default([]),
  /** 0–100, how consequential for the owner. */
  significance: z.number().int().min(0).max(100),
});
export type ResearchItem = z.infer<typeof ResearchItem>;

export const CategoryScan = z.object({
  category: CategoryId,
  /** updates: verified items found; quiet: scanned fully, nothing significant;
   *  failed: the scan itself failed; partial: some sources failed. */
  state: z.enum(['updates', 'quiet', 'partial', 'failed']),
  note: z.string().trim().max(500).default(''),
  failedSources: z.array(z.string().trim().max(300)).max(40).default([]),
});
export type CategoryScan = z.infer<typeof CategoryScan>;

export const SuggestedCategory = z.object({
  name: shortText(80),
  rationale: shortText(600),
  evidence: z.array(httpsUrl).min(1).max(5),
});

/** Payload for POST /api/ingest/edition (daily research task). */
export const EditionSubmission = z.object({
  editionDate: isoDate,
  /** Model that produced the analysis, as reported by the run (e.g. claude-sonnet-5-5). */
  model: shortText(80),
  runStartedAt: isoDateTime,
  items: z.array(ResearchItem).max(120),
  rumors: z.array(ResearchItem).max(30).default([]),
  scans: z.array(CategoryScan).min(1).max(20),
  suggestedCategories: z.array(SuggestedCategory).max(5).default([]),
  /** Ids (canonical URLs) of up to five lead items for the cover. */
  lead: z.array(httpsUrl).max(5).default([]),
  notes: z.string().trim().max(2000).default(''),
  /** 'seed' marks an edition compiled outside the scheduled task (e.g. a build session). */
  kind: z.enum(['research', 'seed']).default('research'),
});
export type EditionSubmission = z.infer<typeof EditionSubmission>;

/** Answer callback from the question task. */
export const AnswerCallback = z.object({
  nonce: z.string().regex(/^[A-Za-z0-9_-]{32,128}$/),
  status: z.enum(['answered', 'failed']),
  answer: z.string().trim().max(20000).default(''),
  citations: z.array(z.object({ url: httpsUrl, title: shortText(300) })).max(20).default([]),
  uncertainty: z.string().trim().max(1000).default(''),
  model: shortText(80),
  error: z.string().trim().max(1000).default(''),
});
export type AnswerCallback = z.infer<typeof AnswerCallback>;

export const AskRequest = z.object({
  question: shortText(2000),
  articleId: z.string().regex(/^[a-f0-9]{16,64}$/).nullable().default(null),
  category: CategoryId.nullable().default(null),
  threadId: z.string().regex(/^[a-f0-9]{16,64}$/).nullable().default(null),
});

export const LoginRequest = z.object({ passphrase: z.string().min(8).max(256) });

export const ItemStatePatch = z
  .object({ read: z.boolean(), saved: z.boolean(), readLater: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'empty patch');

export const FollowPatch = z
  .object({ followed: z.boolean(), favorite: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'empty patch');

export const ProfilePut = z.object({ profile: z.string().trim().max(1500) });

export const WatchlistPut = z.object({
  keywords: z.array(z.string().trim().toLowerCase().min(2).max(60)).max(50),
});

export const SourceCreate = z.object({
  name: shortText(120),
  homepage: httpsUrl,
  feedUrl: httpsUrl,
  categories: z.array(CategoryId).min(1).max(4),
  kind: SourceKind,
  reliability: Reliability,
});

export const SourcePatch = z.object({ enabled: z.boolean() });

export const PushSubscription = z.object({
  endpoint: httpsUrl,
  keys: z.object({
    p256dh: z.string().regex(/^[A-Za-z0-9_-]{40,200}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  }),
});
export type PushSubscriptionInput = z.infer<typeof PushSubscription>;

export const ItemQuery = z.object({
  category: CategoryId.optional(),
  q: z.string().trim().max(200).optional(),
  free: z.coerce.boolean().optional(),
  oss: z.coerce.boolean().optional(),
  local: z.coerce.boolean().optional(),
  fits: z.coerce.boolean().optional(),
  unread: z.coerce.boolean().optional(),
  saved: z.coerce.boolean().optional(),
  later: z.coerce.boolean().optional(),
  since: isoDateTime.optional(),
  edition: isoDate.optional(),
  origin: Origin.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(40),
  offset: z.coerce.number().int().min(0).max(5000).default(0),
});

/* ---------- API response shapes (server -> client) ---------- */

export interface Item {
  id: string;
  title: string;
  canonicalUrl: string;
  categories: CategoryId[];
  publishedAt: string | null;
  dateVerified: boolean;
  status: ReleaseStatus;
  summarized: boolean;
  whatChanged: string | null;
  whyItMatters: string | null;
  practical: string[];
  tryThis: string | null;
  hardware: Hardware | null;
  pricing: Pricing;
  runsLocally: boolean | null;
  sources: SourceRef[];
  demos: SourceRef[];
  significance: number;
  origin: Origin;
  editionDate: string;
  firstSeenAt: string;
  read: boolean;
  saved: boolean;
  readLater: boolean;
  /** Hosted mode: the result of opening the cited page with FireCrawl, when it was opened. */
  pageCheck?: { state: 'confirmed' | 'corrected' | 'unsupported' | 'unreachable'; url: string; at: string; note?: string };
  /** Hosted mode: when the source desk last searched for this story's official page. */
  sourceSearchedAt?: string;
}

export interface CategoryStatus {
  id: CategoryId;
  state: 'updates' | 'quiet' | 'partial' | 'failed' | 'not-scanned';
  note: string;
  checkedAt: string | null;
  itemCount: number;
  failedSources: string[];
}

export interface Edition {
  date: string;
  issue: number;
  publishedAt: string;
  model: string;
  origin: Origin;
  status: 'complete' | 'partial' | 'failed';
  leadIds: string[];
  newCount: number;
  scans: CategoryStatus[];
  suggestedCategories: { name: string; rationale: string; evidence: string[] }[];
  notes: string;
}

export interface CategorySummary {
  id: CategoryId;
  unread: number;
  total: number;
  followed: boolean;
  favorite: boolean;
  status: CategoryStatus;
}

export type JobStatus = 'queued' | 'researching' | 'answered' | 'failed' | 'timeout';

export interface AskJob {
  id: string;
  threadId: string;
  question: string;
  articleId: string | null;
  category: CategoryId | null;
  status: JobStatus;
  createdAt: string;
  updatedAt: string;
  deadlineAt: string;
  answer: string | null;
  citations: { url: string; title: string }[];
  uncertainty: string | null;
  model: string | null;
  error: string | null;
  sessionUrl: string | null;
  mode: 'routine' | 'api' | 'unconfigured';
}
