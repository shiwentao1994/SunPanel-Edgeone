# EdgeOne Makers 配置步骤

1. 在 EdgeOne Makers 创建项目，代码仓库绑定到本项目。
2. PostgreSQL 页面申请并创建数据库，选择项目同工作空间。数据库绑定前缀采用 `MY_PG`，绑定后确认环境变量 `MY_PG_URL`、`MY_PG_SECRET_KEY` 已注入。
3. 打开数据库 SQL 编辑器，执行 `db/0001_init.sql`。这个 SQL 创建业务表和 4 个 RPC 函数。多语句事务通过 PostgreSQL 函数执行，因为 Makers PostgreSQL Data API 单个请求只执行一条 SQL。脚本会撤销 RPC 对 `PUBLIC`、`anon` 和 `authenticated` 的默认执行权限，只授权服务端 `service_role`。
4. 设置 Cloud Functions Secret：`JWT_SECRET`、`PASSWORD_PEPPER`（强烈建议）；可选设置 `PASSWORD_PBKDF2_ITERATIONS`（默认 5000）。`MY_PG_SECRET_KEY` 由 PostgreSQL 绑定提供。
5. 确认 Node.js Cloud Functions 已启用，部署后访问 `/api/health`。返回 `{ code: 0, data: { service: "SunPanel-Edgeone", ... } }` 表示路由可用。
6. 登录默认账号 `admin / 12345678`，立即设置强密码。

## 上传流程

小文件：前端 multipart -> `POST /api/system/file/uploadImg` -> Cloud Function 校验类型、写 Blob、写 file 元数据。

大文件：

1. `POST /api/system/file/createUploadUrl` 获取 `{ uploadUrl, key, contentType }`。
2. 浏览器向 `uploadUrl` 发送 PUT，Content-Type 必须与申请时完全相同。
3. `POST /api/system/file/completeUpload` 提交 `{ key, name }`，服务端强一致读取 Blob 确认上传完成后登记数据库。
4. 前端使用 `/uploads/<key>` 显示图片。

## 排障

- `MY_PG_URL / SECRET_KEY 未配置`：确认数据库已绑定到当前 Makers 项目并重新部署。
- `42P01`：尚未执行初始化 SQL，或表未建在 `public` schema。
- `404` `/api/...`：检查文件路径必须为 `cloud-functions/api/[[default]].js`（文件名的双中括号不能改）。
- 登录后立即掉线：检查 `JWT_SECRET` 是否配置且固定；`auth_epoch` 不能在每次启动时重置。
- PBKDF2 登录提示 Pepper 不匹配：恢复原 Pepper，不要随意重新生成。
- 直传 403：PUT 请求 Content-Type 必须与 `createUploadUrl` 时申请的类型相同，且 URL 未过期。
