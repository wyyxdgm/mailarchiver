import Database from 'better-sqlite3';
import { existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, '..', 'data');
const DB_PATH = join(DATA_DIR, 'mail.db');
const ATTACHMENTS_DIR = join(DATA_DIR, 'attachments');

export interface EmailRecord {
  id: number;
  uid: number;
  folder: string;
  message_id: string;
  subject: string | null;
  from_address: string | null;
  from_name: string | null;
  to_address: string | null;
  cc_address: string | null;
  date: string | null;
  internal_date: string | null;
  text_body: string | null;
  html_body: string | null;
  flags: string | null;
  size: number;
  synced_at: string;
}

export interface AttachmentRecord {
  id: number;
  email_id: number;
  filename: string;
  content_type: string;
  size: number;
  content_id: string | null;
  file_path: string;
  checksum: string | null;
}

export interface SyncState {
  folder: string;
  last_uid: number;
  last_synced: string;
  total_messages: number;
  synced_messages: number;
}

export class MailDatabase {
  private db: Database.Database;

  constructor() {
    // 确保数据目录存在
    if (!existsSync(DATA_DIR)) {
      mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!existsSync(ATTACHMENTS_DIR)) {
      mkdirSync(ATTACHMENTS_DIR, { recursive: true });
    }

    this.db = new Database(DB_PATH);
    this.db.pragma('journal_mode = WAL');
    this.initTables();
  }

  private initTables() {
    // 邮件表
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS emails (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        uid INTEGER NOT NULL,
        folder TEXT NOT NULL,
        message_id TEXT,
        subject TEXT,
        from_address TEXT,
        from_name TEXT,
        to_address TEXT,
        cc_address TEXT,
        date TEXT,
        internal_date TEXT,
        text_body TEXT,
        html_body TEXT,
        flags TEXT,
        size INTEGER DEFAULT 0,
        synced_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(folder, uid)
      );
    `);

    // 附件表
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS attachments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email_id INTEGER NOT NULL,
        filename TEXT NOT NULL,
        content_type TEXT,
        size INTEGER DEFAULT 0,
        content_id TEXT,
        file_path TEXT NOT NULL,
        checksum TEXT,
        FOREIGN KEY (email_id) REFERENCES emails(id) ON DELETE CASCADE
      );
    `);

    // 同步状态表
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sync_state (
        folder TEXT PRIMARY KEY,
        last_uid INTEGER DEFAULT 0,
        last_synced TEXT DEFAULT CURRENT_TIMESTAMP,
        total_messages INTEGER DEFAULT 0,
        synced_messages INTEGER DEFAULT 0
      );
    `);

    // 文件夹表
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS folders (
        name TEXT PRIMARY KEY,
        delimiter TEXT,
        flags TEXT,
        total_messages INTEGER DEFAULT 0,
        unseen INTEGER DEFAULT 0
      );
    `);

    // 创建索引
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_emails_folder ON emails(folder);
      CREATE INDEX IF NOT EXISTS idx_emails_date ON emails(date);
      CREATE INDEX IF NOT EXISTS idx_emails_from ON emails(from_address);
      CREATE INDEX IF NOT EXISTS idx_attachments_email ON attachments(email_id);
    `);
  }

  // 获取同步状态
  getSyncState(folder: string): SyncState | null {
    const stmt = this.db.prepare('SELECT * FROM sync_state WHERE folder = ?');
    return stmt.get(folder) as SyncState | null;
  }

  // 更新同步状态
  updateSyncState(folder: string, lastUid: number, total: number, synced: number) {
    const stmt = this.db.prepare(`
      INSERT INTO sync_state (folder, last_uid, last_synced, total_messages, synced_messages)
      VALUES (?, ?, CURRENT_TIMESTAMP, ?, ?)
      ON CONFLICT(folder) DO UPDATE SET
        last_uid = MAX(last_uid, excluded.last_uid),
        last_synced = CURRENT_TIMESTAMP,
        total_messages = excluded.total_messages,
        synced_messages = excluded.synced_messages
    `);
    stmt.run(folder, lastUid, total, synced);
  }

  // 插入邮件
  insertEmail(email: Omit<EmailRecord, 'id' | 'synced_at'>): number {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO emails 
      (uid, folder, message_id, subject, from_address, from_name, to_address, 
       cc_address, date, internal_date, text_body, html_body, flags, size)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const result = stmt.run(
      email.uid, email.folder, email.message_id, email.subject,
      email.from_address, email.from_name, email.to_address, email.cc_address,
      email.date, email.internal_date, email.text_body, email.html_body,
      email.flags, email.size
    );
    return result.lastInsertRowid as number;
  }

  // 插入附件
  insertAttachment(attachment: Omit<AttachmentRecord, 'id'>) {
    const stmt = this.db.prepare(`
      INSERT INTO attachments (email_id, filename, content_type, size, content_id, file_path, checksum)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      attachment.email_id, attachment.filename, attachment.content_type,
      attachment.size, attachment.content_id, attachment.file_path, attachment.checksum
    );
  }

  // 保存文件夹列表
  saveFolders(folders: Array<{ name: string; delimiter: string; flags: string; total: number; unseen: number }>) {
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO folders (name, delimiter, flags, total_messages, unseen)
      VALUES (?, ?, ?, ?, ?)
    `);
    const insertMany = this.db.transaction((items: typeof folders) => {
      for (const f of items) {
        stmt.run(f.name, f.delimiter, f.flags, f.total, f.unseen);
      }
    });
    insertMany(folders);
  }

  // 获取已同步的邮件数量
  getSyncedCount(folder: string): number {
    const stmt = this.db.prepare('SELECT COUNT(*) as count FROM emails WHERE folder = ?');
    const result = stmt.get(folder) as { count: number };
    return result.count;
  }

  // 获取最后的 UID
  getLastUid(folder: string): number {
    const stmt = this.db.prepare('SELECT MAX(uid) as max_uid FROM emails WHERE folder = ?');
    const result = stmt.get(folder) as { max_uid: number | null };
    return result.max_uid || 0;
  }

  // 获取附件目录
  getAttachmentsDir(): string {
    return ATTACHMENTS_DIR;
  }

  // 统计信息
  getStats(): { totalEmails: number; totalAttachments: number; folders: number } {
    const emails = this.db.prepare('SELECT COUNT(*) as count FROM emails').get() as { count: number };
    const attachments = this.db.prepare('SELECT COUNT(*) as count FROM attachments').get() as { count: number };
    const folders = this.db.prepare('SELECT COUNT(*) as count FROM folders').get() as { count: number };
    return {
      totalEmails: emails.count,
      totalAttachments: attachments.count,
      folders: folders.count
    };
  }

  close() {
    this.db.close();
  }
}
