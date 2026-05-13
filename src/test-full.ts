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
    console.log(chalk.bold.cyan('\n📧 MailTools - 邮件同步测试\n'));
    console.log(chalk.dim(`邮箱: ${config.account}`));
    console.log(chalk.dim(`服务器: ${config.host}:${config.port}\n`));
    
    // 同步 INBOX，限制 10 封（通过小批次）
    // 注意：syncFolder 会同步所有未同步的邮件，batchSize 是每批处理数量
    // 要限制总数，需要修改 syncFolder 或使用新参数
    await mailSync.syncFolder('INBOX', 10);
    
    // 检查附件目录
    const fs = await import('fs');
    const attachDir = join(__dirname, '..', 'data', 'attachments');
    
    if (fs.existsSync(attachDir)) {
      const dirs = fs.readdirSync(attachDir);
      console.log(chalk.bold.cyan('\n📁 附件目录:'));
      console.log(chalk.dim(`共 ${dirs.length} 个邮件附件目录`));
      
      // 显示几个附件
      for (const dir of dirs.slice(0, 3)) {
        const files = fs.readdirSync(join(attachDir, dir));
        console.log(chalk.dim(`  ${dir}/: ${files.join(', ')}`));
      }
    }
    
  } catch (error: any) {
    console.error(chalk.red('错误:'), error.message);
  } finally {
    mailSync.close();
  }
}

main();