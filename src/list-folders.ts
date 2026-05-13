#!/usr/bin/env node
import { readFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import chalk from 'chalk';
import { MailSync } from './mail-sync.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main() {
  // 加载配置
  const configPath = join(__dirname, '..', 'config.json');
  
  if (!existsSync(configPath)) {
    console.error(chalk.red('错误: 未找到 config.json 配置文件'));
    console.log(chalk.dim('请复制 config.example.json 为 config.json 并填入邮箱信息'));
    process.exit(1);
  }
  
  const config = JSON.parse(readFileSync(configPath, 'utf-8'));
  
  // 验证配置
  if (!config.account || !config.password || !config.host) {
    console.error(chalk.red('错误: 配置不完整，请检查 config.json'));
    process.exit(1);
  }
  
  const mailSync = new MailSync(config);
  
  try {
    console.log(chalk.bold.cyan('\n📧 MailTools - 邮件同步工具\n'));
    console.log(chalk.dim(`邮箱: ${config.account}`));
    console.log(chalk.dim(`服务器: ${config.host}:${config.port}\n`));
    
    // 列出文件夹
    console.log(chalk.cyan('正在获取文件夹列表...\n'));
    const folders = await mailSync.listFolders();
    
    console.log(chalk.bold('文件夹列表:'));
    console.log(chalk.dim('─'.repeat(60)));
    
    for (const folder of folders) {
      const name = folder.name.padEnd(30);
      const total = chalk.blue(`${folder.total}`.padStart(6));
      const unseen = folder.unseen > 0 ? chalk.red(` (${folder.unseen} 未读)`) : '';
      console.log(`  ${name} ${total} 封${unseen}`);
    }
    
    console.log(chalk.dim('─'.repeat(60)));
    console.log(chalk.green(`\n✓ 共 ${folders.length} 个文件夹\n`));
    
  } catch (error: any) {
    console.error(chalk.red('错误:'), error.message);
    process.exit(1);
  } finally {
    mailSync.close();
  }
}

main();