# SunPanel-Edgeone

**Sun-Panel 的 EdgeOne Makers 独立移植项目**。本仓库参考 [Bosco1262/Sun-Panel-on-Cloudflare-Worker](https://github.com/Bosco1262/Sun-Panel-on-Cloudflare-Worker) 的单用户模式、API 风格和数据模型，改用 EdgeOne Makers Node.js Cloud Functions + Hono + Makers PostgreSQL + Blob。

> 当前版本是可运行的迁移起步版（0.1.0）：实现单用户登录、面板分组/网站 CRUD、配置读写、文件上传/直传与文件代理的核心路径。它不是原项目所有管理页和全部功能的逐行移植；原项目完整 Vue 3 UI、favicon 多候选、样式设置、导入导出、图片引用回收等模块仍需逐项迁入。不要把本版本当成已完成的 1:1 功能替代品。

## 技术栈

- Frontend: Vite + 原生 JS 管理界面（本版本轻量 UI，后续可替换为上游 Vue 3 前端）
- API: Hono Fetch Handler，运行于 EdgeOne Node.js Cloud Functions
- Database: `@edgeone/makers-pg` → Makers PostgreSQL Data API
- File store: `@edgeone/pages-blob` → Makers Blob
- Auth: `jose` JWT + HttpOnly/Secure/SameSite=Lax Cookie；密码兼容原项目三重 MD5，并支持同格式 PBKDF2-SHA256 + Pepper 哈希迁移

## 与 Cloudflare 版本的主要差异

| 原 Cloudflare 版 | EdgeOne 版 |
|---|---|
| Workers + Hono | Node.js Cloud Functions + Hono Fetch Handler |
| D1 / SQLite | Makers PostgreSQL Data API |
| R2 | Makers Blob |
| `wrangler.toml` 绑定 | Makers 控制台绑定数据库、函数环境变量和 Blob 命名空间 |
| D1 `prepare/bind/batch` | Makers PG 链式 Data API；多语句原子操作改成 PostgreSQL RPC 函数 |
| Worker 静态 Assets | Vite 输出 `dist/`，Makers 托管静态页面 |

## 先决条件

1. 在 EdgeOne Makers 控制台开通 PostgreSQL，创建数据库（名称和地域创建后不能直接改）。
2. 将数据库绑定到 Makers 项目，变量前缀使用默认 `MY_PG`，重新部署使绑定变量生效。
3. 在 PostgreSQL SQL 编辑器中执行 [`db/0001_init.sql`](./db/0001_init.sql) 全文。脚本会建立业务表与 RPC 函数，并撤销 `PUBLIC`、`anon`、`authenticated` 对这些 `SECURITY DEFINER` 函数的执行权限，只授权服务端 `service_role`。
4. 使用 Node.js 20+。

数据库 Data API 使用 `MY_PG_URL` + `MY_PG_SECRET_KEY`。Secret Key 只能放在 Cloud Functions 服务端环境变量，不得使用 `VITE_` 前缀或写入浏览器代码。

## 本地运行

```bash
npm install
cp .env.example .env
# 填入 MY_PG_URL、MY_PG_SECRET_KEY、JWT_SECRET；本地开发时 EdgeOne Makers CLI 会同步/注入已绑定环境变量
npm run build
npm run edge:dev
```

EdgeOne CLI 也可直接执行：

```bash
npm install -g edgeone
edgeone login
edgeone makers link
edgeone makers dev
```

本项目 Vite `dist/` 作为静态输出目录，`cloud-functions/` 是 Makers 函数路由目录。`cloud-functions/api/[[default]].js` 将 `/api/*` 全部交给 Hono，`cloud-functions/uploads/[[default]].js` 处理 `/uploads/*`。

## Makers 环境变量

在项目 Settings / Environment Variables 中配置（或者通过 CLI）：

| 变量 | 必需 | 说明 |
|---|---|---|
| `MY_PG_URL` | 是 | PostgreSQL 绑定自动提供 |
| `MY_PG_SECRET_KEY` | 是 | PostgreSQL 服务端私钥，绝不能暴露给浏览器 |
| `JWT_SECRET` | 是 | 建议使用至少 32 字符随机密钥 |
| `PASSWORD_PEPPER` | 是 | 密码修改必须配置；迁移已有 PBKDF2 哈希时必须原样保留旧 Pepper |
| `PASSWORD_PBKDF2_ITERATIONS` | 否 | PBKDF2 迭代次数，默认及最低 600000，最高 1000000；旧哈希按其自身记录的轮数验证，不受此设置影响 |

`JWT_SECRET` 可以通过 `openssl rand -base64 48` 生成。若要迁移原 Cloudflare 实例中 PBKDF2 格式的密码，必须把原来的 `PASSWORD_PEPPER` 一并原样设置；否则管理员无法登录。旧版三重 MD5 哈希无需 Pepper 即可验证，登录成功后在配置 Pepper 时自动升级为 PBKDF2。

## 部署

推荐从 EdgeOne Makers 网页控制台导入 GitHub 仓库，完整的点击路径、PostgreSQL 建库与 SQL 初始化、数据库绑定、环境变量、构建参数和首次登录验证见 [`docs/EDGEONE-SETUP.zh-CN.md`](./docs/EDGEONE-SETUP.zh-CN.md)。构建命令为 `npm run build`，输出目录 `dist`，项目根目录为仓库根目录。也可以使用 EdgeOne CLI：

```bash
edgeone makers deploy
```

注意：EdgeOne Makers 项目命名规则使用小写字母、数字和连字符，因此控制台项目名建议为 `sunpanel-edgeone`；代码仓库 / 本地目录可以叫 `SunPanel-Edgeone`。

## 文件上传说明

Cloud Functions 请求/响应 body 上限为 6 MB。本项目把普通 multipart 上传限制在 5 MiB；更大的文件由 `createUploadUrl` 生成 Blob 预签名 PUT URL，浏览器直接上传，再调用 `completeUpload` 写入文件元数据。文件代理只接受项目生成的白名单 Key，并设置 MIME、缓存、安全响应头。

## 数据导入

原 D1 的 `wrangler d1 export` SQL 不是 PostgreSQL SQL，不能直接执行。迁移步骤：

1. 先在 Cloudflare D1 导出数据。
2. 将 `item_icon`、`item_icon_group`、`user_config`、`system_setting`、`file` 中的数据按字段映射导入 PostgreSQL。
3. 把 R2 对象迁入 Blob，保持 `yyyy/M/d/<md5>.<ext>` 和 `icons/<md5>.<ext>` Key 不变。
4. 保留 `JWT_SECRET`、`PASSWORD_PEPPER`；旧 cookie/token 不需要迁移，重新登录即可。
5. 校验文件表的 `src` 都能对应 Blob 对象后再切流量。

## 验证状态

在本地环境已通过：

```bash
npm run check
npm run build
```

当前检查包含 JavaScript 语法检查和原版默认密码哈希兼容性单元测试；静态页面构建成功。由于本次执行环境无法连接 npm/GitHub 网络，尚未完成依赖安装、Makers PostgreSQL / Blob 实际请求和 EdgeOne 云端部署验证。首次部署前请先执行 `npm install`，并按部署文档完成 SQL 初始化与环境变量绑定。

## 当前已实现与待迁移

- [x] EdgeOne Node.js Cloud Functions Fetch Handler
- [x] Hono 路由与统一 `{ code, msg, data }` 响应
- [x] PostgreSQL schema、单用户默认设置和原始密码哈希兼容
- [x] JWT Cookie 登录、auth epoch、基础 CSRF Origin 校验
- [x] 登录失败滑动窗口限流 RPC
- [x] 分组 / 网站 CRUD、批量插入、排序 RPC
- [x] 面板 / 搜索引擎 JSON 配置读写
- [x] Blob 直传 URL、完成登记、文件列表、删除与 `/uploads/*` 代理
- [ ] 原项目完整 Vue 3 前端和全部后台管理模块
- [ ] Favicon 候选解析与选择、文件引用计数 / 未引用资源清理
- [ ] 原项目完整导入导出、样式管理、搜索引擎管理和自定义 JS/CSS UI
- [ ] 与原前端进行端到端回归和 EdgeOne 真实环境验证

## 安全提示

- 这是个人单管理员面板。不要公开 `MY_PG_SECRET_KEY`。
- 默认账号 `admin / 12345678`。首次登录后必须通过顶栏「修改密码」更换；修改时需输入当前密码，新密码长度为 8–128 个字符，修改成功会吊销旧会话并要求重新登录。
- `PASSWORD_PEPPER` 必须在服务端环境变量中配置，密码修改接口会在缺少该值时拒绝操作。迁移旧 PBKDF2 哈希时必须使用原 Pepper。登录响应不再向 JSON 暴露 JWT，只通过 HttpOnly Cookie 建立会话。
- 将 `PASSWORD_PEPPER` 作为长期密钥备份；已有 PBKDF2 密码哈希与 Pepper 强绑定，丢失后无法验证原密码。
- 自定义 JS/CSS（后续迁移该功能时）具备页面脚本执行能力，只应填写可信代码。
- 文件上传类型采用白名单；如增加类型，必须同步审查 MIME、下载响应头及 SVG 安全策略。

## License

MIT. This project is a derivative/community port based on Sun-Panel and retains the upstream copyright notice in [`LICENSE`](./LICENSE).
