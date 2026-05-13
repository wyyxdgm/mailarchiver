# MailTools - 邮件同步工具

邮件全量同步工具，支持断点续传，将邮件存储到 SQLite 数据库。

## 功能

1. **下载目录** - 列出邮箱中的所有文件夹
2. **全量同步** - 抓取收件箱所有邮件，支持断点续传
3. **SQLite 存储** - 结构化存储邮件元数据、正文、附件

## 安装

```bash
npm install
```

## 配置

复制 `config.example.json` 为 `config.json`，填入邮箱信息：

```json
{
  "account": "your@email.com",
  "password": "your_password_or_app_token",
  "host": "imap.example.com",
  "port": 993,
  "tls": true
}
```

## 使用

```bash
# 列出所有文件夹
npm run list

# 全量同步收件箱
npm run sync

# 同步指定文件夹
npm run sync -- --folder "Sent"
```

## 数据结构

邮件存储在 `mail.db` SQLite 数据库中，包含以下表：

- `folders` - 邮箱文件夹列表
- `emails` - 邮件元数据（主题、发件人、日期等）
- `attachments` - 附件信息
- `sync_state` - 同步状态（用于断点续传）

附件文件存储在 `attachments/` 目录下。
