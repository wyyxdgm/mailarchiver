import { MailSync } from './mail-sync.js';
import chalk from 'chalk';
import { readFileSync } from 'fs';
import { join } from 'path';

const configPath = join(process.cwd(), 'config.json');
const config = JSON.parse(readFileSync(configPath, 'utf-8'));

async function syncAll() {
  console.log(chalk.bold.cyan('\n📧 MailTools - 全量同步所有文件夹\n'));
  
  const mailSync = new MailSync(config);
  
  try {
    // 获取文件夹列表
    const folders = await mailSync.listFolders();
    console.log(chalk.dim(`共 ${folders.length} 个文件夹\n`));
    
    // 同步每个有邮件的文件夹
    for (const folder of folders) {
      if (folder.total > 0) {
        console.log(chalk.cyan(`\n同步: ${folder.name} (${folder.total} 封)`));
        await mailSync.syncFolder(folder.name, 100);
      } else {
        console.log(chalk.dim(`跳过: ${folder.name} (空)`));
      }
    }
    
    console.log(chalk.green.bold('\n✓ 全量同步完成！'));
    
  } catch (error) {
    console.error(chalk.red('同步出错:'), error);
  } finally {
    mailSync.close();
  }
}

syncAll();