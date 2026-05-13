import { ImapFlow } from 'imapflow';
import { simpleParser, ParsedMail, Attachment } from 'mailparser';
import { writeFileSync, existsSync, mkdirSync } from 'fs';
import { join } from 'path';
import dayjs from 'dayjs';
import chalk from 'chalk';
import { MailDatabase } from './database.js';

export interface MailConfig {
  account: string;
  password: string;
  host: string;
  port: number;
  tls: boolean;
}

export class MailSync {
  private client: ImapFlow;
  private db: MailDatabase;
  private config: MailConfig;
  private attachmentsDir: string;

  constructor(config: MailConfig) {
    this.config = config;
    this.db = new MailDatabase();
    this.attachmentsDir = this.db.getAttachmentsDir();
    
    this.client = new ImapFlow({
      host: config.host,
      port: config.port,
      secure: config.tls,
      auth: {
        user: config.account,
        pass: config.password,
      },
      logger: false,
      emitLogs: false,
    });
  }

  // 列出所有文件夹
  async listFolders(): Promise<Array<{ name: string; delimiter: string; flags: string; total: number; unseen: number }>> {
    await this.client.connect();
    console.log(chalk.green('✓ 已连接到邮箱服务器'));
    
    try {
      const folders: Array<{ name: string; delimiter: string; flags: string; total: number; unseen: number }> = [];
      
      for await (const folder of this.client.listTree()) {
        const mailbox = await this.client.mailboxOpen(folder.path, { readOnly: true });
        folders.push({
          name: folder.path,
          delimiter: folder.delimiter || '/',
          flags: folder.flags?.join(',') || '',
          total: mailbox.exists || 0,
          unseen: mailbox.unseen || 0
        });
        await this.client.mailboxClose();
      }
      
      // 保存到数据库
      this.db.saveFolders(folders);
      
      return folders;
    } finally {
      await this.client.logout();
    }
  }

  // 同步指定文件夹
  async syncFolder(folderName: string = 'INBOX', batchSize: number = 100): Promise<void> {
    console.log(chalk.cyan(`开始同步文件夹: ${folderName}`));
    
    await this.client.connect();
    console.log(chalk.green('✓ 已连接到邮箱服务器'));
    
    try {
      const mailbox = await this.client.mailboxOpen(folderName, { readOnly: true });
      const totalMessages = mailbox.exists || 0;
      
      console.log(chalk.dim(`文件夹 ${folderName} 共有 ${totalMessages} 封邮件`));
      
      // 获取同步状态
      const syncState = this.db.getSyncState(folderName);
      const lastSyncedUid = syncState?.last_uid || 0;
      const alreadySynced = this.db.getSyncedCount(folderName);
      
      if (lastSyncedUid > 0) {
        console.log(chalk.yellow(`上次同步到 UID: ${lastSyncedUid}，已同步 ${alreadySynced} 封`));
        console.log(chalk.yellow('将从断点继续同步...'));
      }
      
      // 获取所有邮件 UID
      const allUids = await this.client.search({ all: true }, { uid: true }) as number[];
      
      if (!allUids || allUids.length === 0) {
        console.log(chalk.dim('没有邮件需要同步'));
        return;
      }
      
      // 过滤出需要同步的 UID（大于上次同步的 UID）
      const uidsToSync = allUids.filter(uid => uid > lastSyncedUid);
      
      console.log(chalk.cyan(`需要同步 ${uidsToSync.length} 封新邮件`));
      
      if (uidsToSync.length === 0) {
        console.log(chalk.green('✓ 所有邮件已同步完成'));
        return;
      }
      
      // 分批同步
      let syncedCount = alreadySynced;
      let lastUid = lastSyncedUid;
      
      for (let i = 0; i < uidsToSync.length; i += batchSize) {
        const batch = uidsToSync.slice(i, i + batchSize);
        console.log(chalk.dim(`正在同步 ${i + 1}-${Math.min(i + batchSize, uidsToSync.length)} / ${uidsToSync.length}`));
        
        for (const uid of batch) {
          try {
            const message = await this.client.fetchOne(uid, {
              uid: true,
              envelope: true,
              source: true,
              flags: true,
              internalDate: true
            }, { uid: true });
            
            if (message) {
              await this.processMessage(message, folderName);
              lastUid = Math.max(lastUid, uid);
              syncedCount++;
            }
          } catch (error) {
            console.error(chalk.red(`处理邮件 UID ${uid} 时出错:`), error);
          }
        }
        
        // 更新同步状态
        this.db.updateSyncState(folderName, lastUid, totalMessages, syncedCount);
        
        // 显示进度
        const progress = ((syncedCount / totalMessages) * 100).toFixed(1);
        console.log(chalk.green(`✓ 进度: ${syncedCount}/${totalMessages} (${progress}%)`));
      }
      
      console.log(chalk.green.bold(`\n✓ 同步完成！共同步 ${syncedCount} 封邮件`));
      
      // 显示统计
      const stats = this.db.getStats();
      console.log(chalk.dim(`数据库统计: ${stats.totalEmails} 封邮件, ${stats.totalAttachments} 个附件`));
      
    } finally {
      await this.client.logout();
    }
  }

  // 处理单封邮件
  private async processMessage(message: any, folder: string): Promise<void> {
    const source = message.source;
    if (!source) return;
    
    // 解析邮件
    const parsed: ParsedMail = await simpleParser(source);
    
    // 插入邮件记录
    const emailId = this.db.insertEmail({
      uid: message.uid,
      folder: folder,
      message_id: parsed.messageId || null,
      subject: parsed.subject || null,
      from_address: parsed.from?.value?.[0]?.address || null,
      from_name: parsed.from?.value?.[0]?.name || null,
      to_address: parsed.to?.value?.map((v: any) => v.address).filter(Boolean).join(', ') || null,
      cc_address: parsed.cc?.value?.map((v: any) => v.address).filter(Boolean).join(', ') || null,
      date: parsed.date ? dayjs(parsed.date).format('YYYY-MM-DD HH:mm:ss') : null,
      internal_date: message.internalDate ? dayjs(message.internalDate).format('YYYY-MM-DD HH:mm:ss') : null,
      text_body: parsed.text || null,
      html_body: parsed.html || null,
      flags: message.flags?.join(',') || null,
      size: Buffer.byteLength(source, 'utf8')
    });
    
    // 处理附件
    if (parsed.attachments && parsed.attachments.length > 0) {
      await this.processAttachments(parsed.attachments, emailId, message.uid);
    }
  }

  // 处理附件
  private async processAttachments(attachments: Attachment[], emailId: number, uid: number): Promise<void> {
    // 为每封邮件创建单独的附件目录
    const emailAttachDir = join(this.attachmentsDir, `${uid}`);
    if (!existsSync(emailAttachDir)) {
      mkdirSync(emailAttachDir, { recursive: true });
    }
    
    for (const attachment of attachments) {
      try {
        const filename = attachment.filename || `attachment_${Date.now()}`;
        const safeFilename = this.sanitizeFilename(filename);
        const filePath = join(emailAttachDir, safeFilename);
        
        // 保存附件文件
        writeFileSync(filePath, attachment.content);
        
        // 计算校验和
        const checksum = this.calculateChecksum(attachment.content);
        
        // 插入附件记录
        this.db.insertAttachment({
          email_id: emailId,
          filename: filename,
          content_type: attachment.contentType || 'application/octet-stream',
          size: attachment.content.length,
          content_id: attachment.contentId || null,
          file_path: filePath,
          checksum: checksum
        });
        
      } catch (error) {
        console.error(chalk.red(`保存附件 ${attachment.filename} 时出错:`), error);
      }
    }
  }

  // 清理文件名
  private sanitizeFilename(filename: string): string {
    return filename
      .replace(/[<>:"/\\|?*]/g, '_')
      .replace(/\s+/g, '_')
      .substring(0, 200);
  }

  // 计算校验和
  private calculateChecksum(buffer: Buffer): string {
    const crypto = await import('crypto');
    return crypto.createHash('md5').update(buffer).digest('hex');
  }

  // 关闭连接
  close(): void {
    this.db.close();
  }
}
