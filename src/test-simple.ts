#!/usr/bin/env node
import { readFileSync, existsSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import Database from 'better-sqlite3';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main() {
  const configPath = join(__dirname, '..', 'config.json');
  const config = JSON.parse(readFileSync(configPath, 'utf-8'));
  
  console.log('配置:', config);
  
  const client = new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.tls,
    auth: {
      user: config.account,
      pass: config.password,
    },
    logger: false,
  });
  
  try {
    console.log('连接中...');
    await client.connect();
    console.log('连接成功！');
    
    // 打开 INBOX
    const mailbox = await client.mailboxOpen('INBOX', { readOnly: true });
    console.log('邮箱信息:', {
      exists: mailbox.exists,
      unseen: mailbox.unseen,
      uidNext: mailbox.uidNext
    });
    
    // 搜索最近10封邮件
    const uids = await client.search({ all: true }, { uid: true }) as number[];
    console.log('找到邮件数:', uids.length);
    
    // 取最后10封
    const last10 = uids.slice(-10);
    console.log('将同步 UID:', last10);
    
    // 初始化数据库
    const dataDir = join(__dirname, '..', 'data');
    const dbPath = join(dataDir, 'mail.db');
    
    // 确保目录存在
    if (!existsSync(dataDir)) {
      mkdirSync(dataDir, { recursive: true });
    }
    
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    
    db.exec(`
      CREATE TABLE IF NOT EXISTS emails (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        uid INTEGER NOT NULL UNIQUE,
        subject TEXT,
        from_address TEXT,
        from_name TEXT,
        to_address TEXT,
        date TEXT,
        text_body TEXT,
        html_body TEXT,
        size INTEGER
      )
    `);
    
    db.exec(`
      CREATE TABLE IF NOT EXISTS attachments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email_id INTEGER,
        filename TEXT,
        content_type TEXT,
        size INTEGER,
        FOREIGN KEY (email_id) REFERENCES emails(id)
      )
    `);
    
    // 同步邮件
    for (const uid of last10) {
      console.log(`\n处理邮件 UID: ${uid}`);
      
      const message = await client.fetchOne(uid, {
        uid: true,
        envelope: true,
        source: true,
      }, { uid: true });
      
      if (!message || !message.source) {
        console.log('  跳过: 无法获取内容');
        continue;
      }
      
      const parsed = await simpleParser(message.source);
      
      console.log('  主题:', parsed.subject || '(无主题)');
      console.log('  发件人:', parsed.from?.text);
      console.log('  日期:', parsed.date);
      console.log('  附件数:', parsed.attachments?.length || 0);
      
      // 插入数据库
      const stmt = db.prepare(`
        INSERT OR REPLACE INTO emails (uid, subject, from_address, from_name, to_address, date, text_body, html_body, size)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      
      const result = stmt.run(
        uid,
        parsed.subject || null,
        parsed.from?.value?.[0]?.address || null,
        parsed.from?.value?.[0]?.name || null,
        parsed.to?.value?.[0]?.address || null,
        parsed.date?.toISOString() || null,
        parsed.text?.substring(0, 1000) || null,
        parsed.html?.substring(0, 1000) || null,
        Buffer.byteLength(message.source as Buffer)
      );
      
      const emailId = result.lastInsertRowid;
      
      // 处理附件
      if (parsed.attachments && parsed.attachments.length > 0) {
        for (const att of parsed.attachments) {
          console.log('    附件:', att.filename, att.contentType, att.content.length, 'bytes');
          
          db.prepare(`
            INSERT INTO attachments (email_id, filename, content_type, size)
            VALUES (?, ?, ?, ?)
          `).run(emailId, att.filename, att.contentType, att.content.length);
        }
      }
    }
    
    // 显示统计
    const emailCount = db.prepare('SELECT COUNT(*) as count FROM emails').get() as { count: number };
    const attCount = db.prepare('SELECT COUNT(*) as count FROM attachments').get() as { count: number };
    
    console.log('\n=== 同步完成 ===');
    console.log('邮件总数:', emailCount.count);
    console.log('附件总数:', attCount.count);
    
    // 显示几封邮件
    console.log('\n=== 数据库内容 ===');
    const emails = db.prepare('SELECT uid, subject, from_address, date FROM emails LIMIT 5').all();
    for (const e of emails) {
      console.log(`[${e.uid}] ${e.subject}`);
      console.log(`    发件人: ${e.from_address}`);
      console.log(`    日期: ${e.date}`);
    }
    
    db.close();
    await client.logout();
    
  } catch (error) {
    console.error('错误:', error);
    process.exit(1);
  }
}

main();