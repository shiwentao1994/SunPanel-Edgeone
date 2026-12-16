# SunPanel-Edgeone

Sun-Panel 的 EdgeOne Makers 适配项目。当前仓库正在将 v0.1 源码归档展开为可直接浏览、修改和 clone 的项目目录。

## 项目结构

展开后将包含：

- `src/`：Hono API、认证、PostgreSQL 与文件存储适配
- `cloud-functions/`：EdgeOne Node.js Cloud Functions 入口
- `db/`：Makers PostgreSQL 初始化 SQL
- `web/`：管理面板前端文件
- `docs/`：中文 EdgeOne 部署说明
- `scripts/`、`test/`：构建脚本与测试

## 本地运行

需要 Node.js 20.18 或更高版本。

```bash
npm install
cp .env.example .env
npm run check
npm test
npm run build
```

## EdgeOne 配置

请先阅读 [EdgeOne 部署说明](docs/EDGEONE-SETUP.zh-CN.md)，准备 Makers PostgreSQL、Blob 和对应环境变量。

## 项目状态

这是 v0.1 核心移植版本，不是原 Sun-Panel 所有功能的完整复刻。原项目完整 Vue 前端、部分管理能力及真实 EdgeOne 生产环境联调仍需继续完善。部署前请在测试环境验证，不要直接用于存放重要数据。

## 许可证

MIT，详见 [LICENSE](LICENSE)。
