#!/usr/bin/env node
import { readFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import chalk from 'chalk';
import { program } from 'commander';
import { MailSync } from './mail-sync.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

program
  .option('-f, --folder <name>', '要同步的文件夹', 'INBOX')
  .option('-b, --batch <size>', '批处理大小', '100')
  .parse(process.argv);

const options = program.opts();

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
    console.log(chalk.dim(`服务器: ${config.host}:${config.port}`));
    console.log(chalk.dim(`文件夹: ${options.folder}`));
    console.log(chalk.dim(`批处理: ${options.batch}\n`));
    
    // 同步邮件
    await mailSync.syncFolder(options.folder, parseInt(options.batch));
    
  } catch (error: any) {
    console.error(chalk.red('错误:'), error.message);
    if (error.code === 'ECONNREFUSED') {
      console.error(chalk.dim('无法连接到邮件服务器，请检查网络和服务器地址'));
    } else if (error.code === 'EAUTH') {
      console.error(chalk.dim('认证失败，请检查用户名和密码'));
    }
    process.exit(1);
  } finally {
    mailSync.close();
  }
}

main();