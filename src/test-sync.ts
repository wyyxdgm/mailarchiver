#!/usr/bin/env node
import { readFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import chalk from 'chalk';
import { MailSync } from './mail-sync.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main() {
  const configPath = join(__dirname, '..', 'config.json');
  
  if (!existsSync(configPath)) {
    console.error(chalk.red('错误: 未找到 config.json'));
    process.exit(1);
  }
  
  const config = JSON.parse(readFileSync(configPath, 'utf-8'));
  const mailSync = new MailSync(config);
  
  try {
    console.log(chalk.bold.cyan('\n📧 测试同步 10 封邮件\n'));
    
    // 先列出文件夹
    console.log(chalk.dim('获取文件夹列表...'));
    const folders = await mailSync.listFolders();
    console.log(chalk.green(`✓ 找到 ${folders.length} 个文件夹\n`));
    
    // 同步 INBOX，限制 10 封
    await mailSync.syncFolder('INBOX', 10);
    
    // 检查数据
    const db = (mailSync as any).db;
    const stats = db.getStats();
    
    console.log(chalk.bold.cyan('\n📊 数据库统计:'));
    console.log(chalk.dim('─'.repeat(40)));
    console.log(`  邮件总数: ${stats.totalEmails}`);
    console.log(`  附件总数: ${stats.totalAttachments}`);
    console.log(`  文件夹数: ${stats.folders}`);
    
    // 查看几封邮件
    const emails = db.db.prepare('SELECT uid, subject, from_address, date FROM emails LIMIT 5').all();
    console.log(chalk.bold.cyan('\n📬 最近同步的邮件:'));
    console.log(chalk.dim('─'.repeat(60)));
    for (const email of emails) {
      console.log(`  [${email.uid}] ${chalk.yellow(email.subject || '(无主题)')}`);
      console.log(`       发件人: ${email.from_address}`);
      console.log(`       日期: ${email.date}`);
    }
    
  } catch (error: any) {
    console.error(chalk.red('错误:'), error.message);
    console.error(error.stack);
  } finally {
    mailSync.close();
  }
}

main();