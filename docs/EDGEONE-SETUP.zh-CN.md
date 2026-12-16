# EdgeOne Makers 网页控制台部署教程

本教程针对仓库 `shiwentao1994/SunPanel-Edgeone`。全程可在 EdgeOne Makers 网页控制台完成，不需要先安装 EdgeOne CLI。

> 本项目目前是 Sun-Panel 的 0.1 核心迁移版：已包含轻量导航页、登录、分组/网站 CRUD 和后端文件 API，不是原版所有 Vue 管理功能的完整移植。首次上线请先用 Preview / 测试域名验证，不要直接承载重要生产数据。

## 一、部署前准备

1. 确保 GitHub 仓库可访问：<https://github.com/shiwentao1994/SunPanel-Edgeone>
2. 登录腾讯云 EdgeOne 控制台，进入 Makers 并开通服务。
3. 准备两个随机密钥：
   - `JWT_SECRET`：JWT 签名密钥，建议至少 32 字符。
   - `PASSWORD_PEPPER`：密码哈希 Pepper，建议至少 32 字符。密码修改功能要求此变量已配置；若迁移已有 PBKDF2 密码，必须沿用旧项目原来的 Pepper，不能重新生成。
4. 建议用密码管理器生成并保存密钥。不要把这两个值写入 GitHub 仓库、前端代码或截图。

## 二、从 GitHub 导入并创建 Makers 项目

1. 在 Makers 项目列表点击「创建项目」。
2. 选择「导入 Git 仓库」。
3. 第一次使用 GitHub 时，点击 GitHub 连接并授权 EdgeOne Makers 访问仓库。只授权需要部署的仓库即可。
4. 在仓库列表选择 `shiwentao1994/SunPanel-Edgeone`。
5. 项目名称建议填写 `sunpanel-edgeone`（小写字母、数字、连字符）。
6. 选择加速区域后进入构建配置。项目根目录留空或填写 `./`。
7. 设置构建参数：
   - 安装命令：`npm install`（若控制台自动安装依赖，则保留默认安装流程）。
   - 构建命令：`npm run build`。
   - 输出目录：`dist`。
   - Node.js 构建环境：选择 20.x 或平台提供的兼容版本；项目要求 Node.js 20.18.0 或更高版本。
8. 完成创建。首次构建可以先让它完成；数据库和密钥配置好后再重新部署。

## 三、创建 PostgreSQL 数据库并初始化表

1. 在 EdgeOne 控制台切换到目标工作空间。
2. 打开「存储」→「PostgreSQL」。首次使用按页面提示申请开通。
3. 点击「创建数据库」，填写数据库名称，选择可用地域（例如广州或新加坡），然后创建。数据库名称、别名和地域创建后不可直接修改。
4. 打开数据库详情页左侧的「SQL 编辑器」。
5. 在 GitHub 仓库打开 `db/0001_init.sql`：<https://github.com/shiwentao1994/SunPanel-Edgeone/blob/main/db/0001_init.sql>，复制文件全部内容。
6. 将 SQL 粘贴到 PostgreSQL SQL 编辑器并执行。确认执行成功后再进行下一步。该脚本会创建面板数据表、系统设置及服务端 RPC 函数；不要把数据库设置为浏览器公开访问。

官方数据库流程：<https://cloud.tencent.com.cn/document/product/1552/142058>。

## 四、把数据库绑定到 Makers 项目

1. 在 PostgreSQL 数据库详情页点击「项目绑定」（或右上角「绑定项目」）。
2. 选择第二步创建的 `sunpanel-edgeone` 项目。
3. 变量前缀保持默认值 `MY_PG`。
4. 确认绑定。平台会向项目注入 `MY_PG_URL` 与 `MY_PG_SECRET_KEY`。
5. 绑定后需要重新部署，才能让新的绑定变量进入函数运行环境。

**不要手工复制或公开 `MY_PG_SECRET_KEY`。** 它是服务端密钥，不能放进任何 `VITE_*` 变量。

## 五、在项目设置中添加服务端环境变量

进入项目「设置」或「项目设置」→「环境管理」，选择 Production 环境，点击编辑/环境变量配置，添加：

| 变量名 | 值 |
|---|---|
| `JWT_SECRET` | 你生成的随机长密钥 |
| `PASSWORD_PEPPER` | 你生成并妥善保存的随机长密钥 |
| `PASSWORD_PBKDF2_ITERATIONS` | 可选；默认 600000，最低值 600000 |

`MY_PG_URL` 和 `MY_PG_SECRET_KEY` 应由上一步数据库绑定自动提供，不要自行填入占位值。如果控制台将 Preview 和 Production 环境变量分开管理，Preview 也要配置对应变量；测试环境不要误用另一套数据库密钥。

保存变量后，必须重新部署：环境变量变更不会追溯更新既有部署，只对新部署生效。

## 六、确认 Functions 路由和 Blob

本仓库已经包含以下函数入口，不需要在控制台手工新建函数：

- `cloud-functions/api/[[default]].js`：将 `/api/*` 交给 Hono。
- `cloud-functions/uploads/[[default]].js`：处理 `/uploads/*` 文件读取代理。

在项目函数管理中确认 Node.js Cloud Functions 已启用，并按项目地域配置可用的函数部署区域。函数文件按 `cloud-functions` 目录映射路由；`[[default]].js` 是多层路径的 catch-all 入口。

Blob 命名空间 `sunpanel-uploads` 不需要预先手动创建：项目第一次调用 Blob SDK 的 `getStore` 时会自动创建。控制台的 Blob 页面主要用于浏览命名空间和对象；文件写入由应用 SDK 执行。

## 七、部署和首次验证

1. 确认数据库已初始化、数据库已绑定、环境变量已保存。
2. 在 Makers 项目页对最新 Git 提交点击部署/重新部署，或等待 GitHub `main` 分支自动触发部署。
3. 等待构建记录显示成功，打开项目分配的访问域名。
4. 访问 `https://你的域名/api/health`。应返回 JSON，内容包含 `SunPanel-Edgeone` 和 `EdgeOne Makers Node.js Cloud Functions`。
5. 打开首页，使用初始账号登录：
   - 用户名：`admin`
   - 初始密码：`12345678`
6. 登录后点击顶栏「修改密码」，输入当前密码、新密码和确认密码。修改成功后会自动退出，使用新密码重新登录。
7. 创建一个分组，再添加一个网站；刷新页面，确认数据仍然存在。
8. 退出登录，再访问首页，确认需要重新登录。

## 八、常见故障排查

| 现象 | 优先检查 |
|---|---|
| `/api/health` 返回 404 | 确认仓库中 `cloud-functions/api/[[default]].js` 路径和双中括号文件名未变，且 Cloud Functions 已启用。 |
| 首页能打开，但 API 返回 500 | 打开部署记录与 Functions 日志；先检查数据库是否绑定、初始化 SQL 是否完整执行。 |
| 提示缺少 `JWT_SECRET` | 项目服务端环境变量中添加该变量并重新部署。 |
| 登录失败或数据库错误 | 检查 `MY_PG_URL`、`MY_PG_SECRET_KEY` 是否由数据库绑定自动注入，并确认已重新部署。 |
| 修改密码提示缺少 Pepper | 配置 `PASSWORD_PEPPER` 后重新部署，再次登录修改密码。 |
| 原 PBKDF2 密码不能登录 | 必须恢复原系统使用的 `PASSWORD_PEPPER`；不要随意生成新的 Pepper。 |
| 上传直传返回 403 | 预签名 PUT 请求的 Content-Type 必须与创建上传 URL 时申请的类型相同，且 URL 未过期。 |

## 九、重要限制

- 默认账号密码是公开的初始值。务必立即修改，且不要继续使用示例密码。
- 当前前端是轻量管理界面；上游完整 Vue 3 设置页、样式管理、Favicon 多候选、完整导入导出和图片引用清理等尚未移植。
- 文件上传/删除/代理接口已在后端，但当前轻量 UI 尚未提供完整的文件管理页面。
- `db/0001_init.sql` 用于新建本项目数据库，不要在已有业务数据的数据库中未经备份就重复执行。
- 首次部署前尚未在你的 EdgeOne 账户内实际执行，因此数据库配额、地域可用性、函数地域权限和账号套餐以控制台显示为准。

## 官方参考

- [导入 Git 仓库](https://pages.edgeone.ai/document/importing-a-git-repository)
- [Makers 构建与环境管理](https://pages.edgeone.ai/zh/document/build-guide)
- [PostgreSQL 快速开始](https://cloud.tencent.com.cn/document/product/1552/142058)
- [Node.js Functions 路由](https://pages.edgeone.ai/zh/document/node-functions)
- [Blob 存储与直传](https://pages.edgeone.ai/zh/document/blob-storage)
