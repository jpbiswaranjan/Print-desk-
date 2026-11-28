import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export interface PrintSettingsData {
  paperSize: 'A4' | 'A5' | 'PHOTO_4X6' | 'PHOTO_5X7' | 'CUSTOM';
  customWidthMm?: number;
  customHeightMm?: number;
  orientation: 'portrait' | 'landscape';
  colorMode: 'bw' | 'color';
  copies: number;
  scaling: 'fit' | 'actual';
  pageRange: string;
  placement: 'upper_half' | 'center' | 'lower_half' | 'custom';
  customOffsetYMm?: number;
  enhancement: 'original' | 'crisp_bw' | 'magic_color';
  idCardMode?: 'front_and_back' | 'front_only' | 'back_only';
  idCardPreset?: 'cr80';
  marginMm?: number;
}

// ============================================================================
// Permanent Per-PC Station Architecture (No Operator Login Required)
// ============================================================================
export const pcStations = pgTable('pc_stations', {
  pcId: text('pc_id').primaryKey(), // e.g., "HP240", "VICTUS15"
  shopName: text('shop_name').notNull().default('PrintDesk Cyber Café'),
  displayName: text('display_name').notNull(),
  uploadCode: text('upload_code').notNull().unique(), // Permanent unguessable upload key
  uploadsEnabled: boolean('uploads_enabled').notNull().default(true),
  bwPrinter: text('bw_printer').notNull().default(''),
  colorPrinter: text('color_printer').notNull().default(''),
  samePrinter: boolean('same_printer').notNull().default(false),
  uploadLimitMb: integer('upload_limit_mb').notNull().default(25),
  autoPrint: boolean('auto_print').notNull().default(false),
  autoClearMinutes: integer('auto_clear_minutes').notNull().default(30),
  theme: text('theme').notNull().default('dark'),
  lastHeartbeatAt: timestamp('last_heartbeat_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const stationPrintJobs = pgTable('station_print_jobs', {
  jobId: text('job_id').primaryKey(),
  pcId: text('pc_id')
    .references(() => pcStations.pcId, { onDelete: 'cascade' })
    .notNull(),
  source: text('source').notNull().default('cloud'), // 'cloud' | 'local'
  clientRequestId: text('client_request_id'),
  customerName: text('customer_name'),
  jobName: text('job_name'),
  jobType: text('job_type').notNull().default('document'), // 'id_card' | 'document' | 'photo'
  printSettings: jsonb('print_settings').$type<PrintSettingsData>().notNull(),
  status: text('status').notNull().default('pending_review'), // 'receiving' | 'pending_review' | 'printing' | 'completed' | 'failed' | 'cancelled'
  errorMessage: text('error_message'),
  assignedPrinter: text('assigned_printer'),
  fileCount: integer('file_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  submittedAt: timestamp('submitted_at').defaultNow().notNull(),
  completedAt: timestamp('completed_at'),
});

export const stationJobFiles = pgTable('station_job_files', {
  fileId: text('file_id').primaryKey(),
  jobId: text('job_id')
    .references(() => stationPrintJobs.jobId, { onDelete: 'cascade' })
    .notNull(),
  storagePath: text('storage_path').notNull(),
  originalFilename: text('original_filename').notNull(),
  fileType: text('file_type').notNull(),
  fileSize: integer('file_size').notNull(),
  slot: text('slot').notNull().default('file'), // 'front' | 'back' | 'file'
  pageCount: integer('page_count').notNull().default(1),
  rotation: integer('rotation').notNull().default(0),
  uploadedAt: timestamp('uploaded_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  deletedAt: timestamp('deleted_at'),
});

export const pcStationsRelations = relations(pcStations, ({ many }) => ({
  jobs: many(stationPrintJobs),
}));

export const stationPrintJobsRelations = relations(stationPrintJobs, ({ one, many }) => ({
  station: one(pcStations, {
    fields: [stationPrintJobs.pcId],
    references: [pcStations.pcId],
  }),
  files: many(stationJobFiles),
}));

export const stationJobFilesRelations = relations(stationJobFiles, ({ one }) => ({
  job: one(stationPrintJobs, {
    fields: [stationJobFiles.jobId],
    references: [stationPrintJobs.jobId],
  }),
}));

// Legacy tables preserved non-destructively in PostgreSQL
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const shops = pgTable('shops', {
  shopId: text('shop_id').primaryKey(),
  ownerUid: text('owner_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  shopName: text('shop_name').notNull(),
  pcName: text('pc_name').notNull().default('COUNTER-PC-01'),
  status: text('status').notNull().default('active'),
  bwPrinter: text('bw_printer').default(''),
  colorPrinter: text('color_printer').default(''),
  samePrinter: boolean('same_printer').notNull().default(false),
  uploadLimitMb: integer('upload_limit_mb').notNull().default(25),
  sessionExpiryMinutes: integer('session_expiry_minutes').notNull().default(60),
  autoPrint: boolean('auto_print').notNull().default(false),
  autoClearMinutes: integer('auto_clear_minutes').notNull().default(30),
  theme: text('theme').notNull().default('dark'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const uploadSessions = pgTable('upload_sessions', {
  sessionId: text('session_id').primaryKey(),
  shopId: text('shop_id')
    .references(() => shops.shopId, { onDelete: 'cascade' })
    .notNull(),
  sessionTokenHash: text('session_token_hash').notNull().unique(),
  active: boolean('active').notNull().default(true),
  paused: boolean('paused').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at').notNull(),
});

export const printJobs = pgTable('print_jobs', {
  jobId: text('job_id').primaryKey(),
  shopId: text('shop_id')
    .references(() => shops.shopId, { onDelete: 'cascade' })
    .notNull(),
  sessionId: text('session_id').references(() => uploadSessions.sessionId, {
    onDelete: 'set null',
  }),
  source: text('source').notNull().default('cloud'),
  clientRequestId: text('client_request_id'),
  customerName: text('customer_name'),
  jobName: text('job_name'),
  jobType: text('job_type').notNull().default('document'),
  printSettings: jsonb('print_settings').$type<PrintSettingsData>().notNull(),
  status: text('status').notNull().default('pending_review'),
  errorMessage: text('error_message'),
  assignedPrinter: text('assigned_printer'),
  fileCount: integer('file_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  submittedAt: timestamp('submitted_at').defaultNow().notNull(),
  completedAt: timestamp('completed_at'),
});

export const jobFiles = pgTable('job_files', {
  fileId: text('file_id').primaryKey(),
  jobId: text('job_id')
    .references(() => printJobs.jobId, { onDelete: 'cascade' })
    .notNull(),
  storagePath: text('storage_path').notNull(),
  originalFilename: text('original_filename').notNull(),
  fileType: text('file_type').notNull(),
  fileSize: integer('file_size').notNull(),
  slot: text('slot').notNull().default('file'),
  pageCount: integer('page_count').notNull().default(1),
  rotation: integer('rotation').notNull().default(0),
  uploadedAt: timestamp('uploaded_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  deletedAt: timestamp('deleted_at'),
});
