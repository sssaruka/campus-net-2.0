# 上线后 10 项问题修复 · 设计文档

- 日期：2026-12-13
- 范围：校园网 2.0 前台/后台体验修复
- 状态：已与用户确认，待实现
- 数据层：**不新增/不修改表结构**

## 1. 背景与目标

网站已在 `https://8.148.183.90:8443` 上线。根据实际使用反馈，修复 10 个问题：

1. 真题下载提示需登录
2. 校园社区没有分版块，发帖表单在页面最上方
3. 缺少个人中心
4. 真题上传后看不到审核进度
5. 首页顶部大栏目跳转不对
6. 热度/下载量/点赞数是假数据且无生成入口
7. 顶部学校可以手动切换
8. 最新公告点击不了
9. 后台登录页和普通登录页没有区分
10. 登录页左上角有多余的可点击链接

已确认的产品决策：

- 下载**保留登录要求**；上传仍需登录。
- 学校信息**所有人固定**：登录用户锁定注册学校；游客只看默认启用学校，不能切换。
- 社区采用**顶部版块标签 + 列表**，发帖表单移入弹窗。
- 个人中心包含**资料编辑 + 我的上传 + 我的帖子**。
- 审核未通过**只显示状态**，不新增驳回理由字段。
- 演示真题不补真实文件，meta-only 条目在前台明确标注“仅登记，暂无可下载文件”。
- 后台登录复用现有登录页的 `?admin=1` 模式做视觉区分，不新建独立页面。

## 2. 现状与根因

| 问题 | 现状/根因 |
|---|---|
| 下载需登录 | 服务端 `POST /api/exams/:id/download` 有 `requireLogin`；前端 `Auth.current()` 只读 localStorage，页面加载不调用 `/api/auth/me`，登录态可能误判；按钮文案始终写“需登录”。当前 4 条演示真题全部为 `file_kind='meta'`，没有真实文件。 |
| 社区布局 | `community.html` 发帖表单在页面最上方；版块只是筛选下拉，列表平铺；版块常量在 `app.js`、`community.html`、`posts.js` 三处硬编码。 |
| 无个人中心 | 导航仅显示昵称 + 退出；无资料查看/编辑，无“我的上传/帖子”接口。 |
| 无审核进度 | `GET /api/exams` 只返回 `approved && visible=1`；没有查询本人全部状态（pending/approved/rejected）的接口。 |
| 首页跳转 | `index.html` 顶部导航使用 `#panel-*` 页内锚点，粘性导航会遮挡目标；与内页导航行为不一致。 |
| 假指标 | 路径 `views` 无自增入口；真题 `downloads/likes` 种子值固定，点赞无接口；前台和后台都在展示/排序。 |
| 学校切换 | 后端 `withSchool` 对游客读 `campus_net_school` Cookie；`auth.js` 注入游客切换器；`index.html` 另有只改 localStorage 的学校下拉，误导且无效。 |
| 公告不可点 | 前台公告卡是 `href="#"`，没有事件；后台“公告与设置”已有新增/编辑/删除。 |
| 后台登录无区分 | `admin.js` 闸门跳 `register.html?redirect=admin.html`，与普通登录同一页面、同一视觉。 |
| 登录页多余链接 | `register.html` 使用完整主导航（logo + 首页 + 社区 + 返回首页），左上角有多个可点链接。 |

## 3. 总体方案

### 3.1 登录态与下载（问题 1）

**前端会话刷新**

- `Auth` 增加统一刷新：页面加载时 `Auth.mountNavbar()` 先按缓存渲染，再调用 `api.auth.me()`；返回后更新缓存并重绘导航、用户卡、学校徽标。
- 暴露 `Auth.ready()`（返回 me 的 Promise），需要登录态才能正确渲染的页面使用它。
- 下载/上传操作不再以 localStorage 缓存作为最终判断，**以服务端响应为准**。

**下载按钮状态**

`js/exams.js` 在打开详情时按以下规则渲染：

| 条件 | 按钮文案 | 行为 |
|---|---|---|
| `file.kind === 'meta'` | `仅登记 · 暂无可下载文件` | 禁用，不请求下载接口；详情显示“演示/登记文件，暂不提供文件内容” |
| 未登录 + 可下载 | `登录后下载` | 跳 `register.html?redirect=exams.html` |
| 已登录 + 可下载 | `下载` | 调 `POST /api/exams/:id/download`；若返回 401，清缓存并跳登录 |

- 服务端保持 `requireLogin` 不变。
- 上传成功后提示改为“已提交，待管理员审核；可在个人中心查看审核进度”，并提供跳转链接。

### 3.2 假指标（问题 6）

**前台**

- `js/app.js`：移除路径 `views`（🔥）、真题 `downloads/likes`（⬇/👍）展示；不再按这两个指标排序。
- `js/paths.js`：移除“🔥 N 次浏览”；保留分类、更新日期。
- `js/exams.js`：列表和详情移除下载量/点赞数；改为“可下载 / 仅登记”文件标签。

**后台**

- `js/admin.js`：移除路径表格“浏览热度”列与新增/编辑表单的 `views` 字段；移除真题表格的下载/点赞列。
- 数据库字段 `paths.views`、`exams.downloads`、`exams.likes` **保留不动**（不清数据），只是不再展示/不再作为排序依据。

**排序**

- `dao/paths.js`：`ORDER BY updated DESC, id DESC`。
- `dao/exams.js`：`ORDER BY date DESC, id DESC`。
- 前端删除按 metrics 的 sort。

### 3.3 导航与学校（问题 5、7、10）

**首页导航**

- `index.html` 顶部导航改为独立页面：`paths.html` / `exams.html` / `community.html`。
- Banner 的“进入真题库/去逛逛”改为页面链接；“开始浏览 ↓”滚动到版块区 `#sections`。
- 给 `#sections` 和 `.panel` 增加 `scroll-margin-top: 80px`，避免吸顶导航遮挡。

**学校固定**

后端 `withSchool`：

- 登录用户：使用 `req.user.school_id`（`super` 仍为 `null`）。
- 游客：始终使用 `firstEnabled()` 返回的默认启用学校，**忽略 `campus_net_school` Cookie**。
- `POST /api/schools/select` 保留为兼容路由，但固定返回 `403 { ok:false, message:'学校由注册信息决定，不能切换' }`，不再写 Cookie。
- 新增 `GET /api/schools/current`：返回 `req.school`（无则 `null`），无需登录。

前端：

- `index.html` 删除 `#schoolSelect` 下拉，改为只读 `<span class="school-badge" data-school-badge>`。
- `auth.js`：
  - 游客导航：只读学校徽标 + “注册 / 登录”；不再注入切换器。
  - 登录导航：昵称（学校）+ “个人中心” + “退出”。
  - 统一填充所有 `[data-school-badge]`：已登录用 `u.school.name`，游客调 `/api/schools/current`。
- `app.js` 删除 `bindSchool` 和 `campus_net_2_school` localStorage 逻辑。
- 注册页保留学校下拉（注册时决定学校），登录页不需要学校选择。

### 3.4 社区（问题 2）

**页面结构（community.html）**

- 顶部：`校园社区` 标题 + 简介 + **“＋ 发帖”按钮**。
- 工具条：搜索框 + 版块标签（全部 / 二手交易 / 失物招领 / 学习交流），标签显示帖子数量。
- 主列表：当前版块帖子卡片。
- 发帖表单移入 `.sheet-modal` 弹窗（复用真题页的弹层样式），包含版块、标题、正文、发帖人提示。

**交互（community.js）**

- 列表数据仍为学校内已审核帖子；`api.posts.list` 返回的 `boards` 作为版块来源，前台不再硬编码。
- 版块标签本地过滤；搜索保持 300ms 防抖。
- 点击“发帖”：
  - 未登录 → `Auth.loginUrl('community.html')`。
  - 已登录 → 打开弹窗；版块默认选中当前标签（若当前为“全部”则选第一个版块）。
- 提交成功：关闭弹窗，显示“已提交，待管理员审核”，并给出“个人中心查看进度”链接；重新拉取列表（新帖 pending，不会出现在列表）。
- 首页 `api.site.home` 增加 `boards` 字段，`app.js` 的社区版块标签改用该字段。

### 3.5 个人中心与审核进度（问题 3、4）

**新页面**

- `profile.html` + `js/profile.js`。
- 导航栏增加“个人中心”；首页用户卡增加“个人中心”入口，退出登录保留。
- 未登录访问 → `register.html?redirect=profile.html`。

**页面结构**

三个页签：

1. **个人资料**
   - 可编辑：昵称、姓名、学号、学院、学历、入学年份。
   - 只读：邮箱、学校、角色。
   - 保存后刷新缓存与导航昵称。
   - 本轮不做改密码/头像。
2. **我的上传**
   - 字段：标题、课程、学期、日期、文件类型（图片可下载 / 仅登记）、状态。
   - 状态映射：`pending → 待审核`、`approved → 已通过`、`rejected → 未通过`。
   - `approved && visible=0` 显示“已通过 · 暂未展示”。
   - `approved && visible=1` 可跳转 `exams.html`。
3. **我的帖子**
   - 字段：版块、标题、时间、状态。
   - 状态映射：`pending → 待审核`、`approved → 已发布`、`banned → 已下架`。
   - 已发布可跳转 `post.html?id=...`。

**新增 API**

| 方法 | 路径 | 权限 | 说明 |
|---|---|---|---|
| GET | `/api/auth/profile` | 登录 | 返回个人资料（含 name/sid/college/degree/year/school/role） |
| PUT | `/api/auth/profile` | 登录 | 更新白名单字段：nickname/name/sid/college/degree/year；邮箱、学校、角色不可改 |
| GET | `/api/exams/mine` | 登录 | 本人真题，含 pending/approved/rejected，按日期倒序；超管无学校时返回空列表 |
| GET | `/api/posts/mine` | 登录 | 本人帖子，含 pending/approved/banned，按时间倒序；超管无学校时返回空列表 |

**校验**

- nickname：去空格后 2～16 字符（与注册一致）。
- name ≤ 50、sid ≤ 20、college ≤ 50。
- degree ∈ {本科, 硕士, 博士, 空}；year 为 4 位数字或空。
- 未提供任何合法字段 → 400。
- 所有查询按 `req.user.school_id` 作用域；`exams/mine` 再按 `uploader_id=req.user.id`，`posts/mine` 按 `author_id=req.user.id`。

**DAO**

- `users.updateProfile(id, d)`：白名单动态 UPDATE。
- `exams.listMine(schoolId, uploaderId)`：`ORDER BY date DESC, id DESC`。
- `posts.listMine(schoolId, authorId)`：`ORDER BY created_at DESC, id DESC`。

### 3.6 公告（问题 8）

- `index.html` 增加公告详情弹层。
- `app.js` 的公告卡改为可点击（阻止默认跳转），点击打开详情弹层，展示完整公告内容。
- 公告数量 > 3 时，显示“查看全部公告”入口，弹层内列出全部公告。
- 后台已具备新增/编辑/删除公告能力（“公告与设置”），本轮不改后端。

### 3.7 登录页与后台登录（问题 9、10）

**登录页头部**

- `register.html` 删除完整主导航。
- 替换为最简头部：左侧不可点击的品牌标识，右侧唯一一个“← 返回首页”链接。
- 删除页面副标题中的演示管理员账号提示。

**管理员模式**

- 访问 `register.html?admin=1` 时：
  - `document.title` 改为“管理员登录 | 校园网 2.0”。
  - 隐藏“注 册”页签和注册表单；隐藏“还没有账号？去注册”。
  - 页面标题“管理员登录”，副标题说明需管理员账号 + 动态口令。
  - `body` 增加 `admin-auth-mode` 类：深色/藏青风格、管理员标识“管理后台 · 仅管理员”。
  - 登录成功后默认跳 `admin.html`；若带 `redirect` 参数则优先该参数。
  - 登录成功的账号若不是 `admin/super`，显示“该账号不是管理员，请使用普通登录入口”，不跳后台。
- `admin.js` 权限闸门链接改为 `register.html?admin=1&redirect=admin.html`。
- 普通登录页仍可登录管理员（两段式 TOTP 不变），但后台入口有独立视觉区分。

### 3.8 缓存与版本

- 所有 HTML 的 `<link rel="stylesheet">` 与 `<script src>` 增加版本查询串（如 `?v=20261213`），确保部署后不加载旧缓存。
- Nginx 配置不变。

## 4. 变更文件清单

**前端**

- `index.html`：导航页面化、学校静态徽标、公告弹层、版块数据动态、缓存版本、开始浏览锚点。
- `community.html`：顶部发帖按钮、版块标签、发帖弹窗。
- `register.html`：最简头部、管理员模式标识、缓存版本。
- `exams.html`：下载按钮初始文案、缓存版本。
- `paths.html`、`post.html`：缓存版本（导航已为页面链接）。
- `admin.html`：缓存版本。
- 新增 `profile.html`。
- `js/api.js`：`schools.current`、`auth.getProfile/updateProfile`、`exams.mine`、`posts.mine`。
- `js/auth.js`：me 刷新、`Auth.ready`、静态学校徽标、个人中心入口。
- `js/app.js`：导航相关、公告弹层、移除假指标与学校切换、动态 boards。
- `js/community.js`：版块标签、弹窗发帖、审核进度提示。
- `js/exams.js`：下载按钮状态、meta-only 禁用、移假指标。
- `js/paths.js`：移除浏览量。
- `js/register.js`：管理员模式、角色校验、默认跳转。
- `js/admin.js`：移除假指标展示、闸门链接改管理员模式。
- 新增 `js/profile.js`。
- `css/style.css`：学校徽标、公告弹层、社区头部/版块计数、个人中心、管理员模式、scroll-margin。

**后端**

- `server/src/middleware/auth.js`：游客固定默认学校，忽略选校 Cookie。
- `server/src/routes/schools.js`：新增 `GET /current`；`POST /select` 改为 403。
- `server/src/routes/auth.js`：新增 `GET/PUT /profile`。
- `server/src/routes/exams.js`：新增 `GET /mine`。
- `server/src/routes/posts.js`：新增 `GET /mine`。
- `server/src/routes/site.js`：`/home` 增加 `boards`。
- `server/src/dao/users.js`：`profileUser`、`updateProfile`。
- `server/src/dao/exams.js`：`listMine`、排序改为日期。
- `server/src/dao/posts.js`：`listMine`。
- `server/src/dao/paths.js`：排序改为更新时间。

**测试**

- 更新 `server/test/schools.test.js`：select 403、current 默认校、游客忽略 Cookie。
- 新增 `server/test/profile.test.js`：资料读写/校验/白名单/学校不改。
- 更新 `server/test/exams.test.js`：mine 接口、排序、下载 401/200 回归。
- 更新 `server/test/posts.test.js`：mine 接口。
- 更新涉及 `site.home` 的测试（新增 boards）。
- 更新 `.workbuddy/smoke-test-dynamic.js` 以匹配新 DOM/流程。

## 5. 测试与验收

**后端**

- 需要独立测试库（`campus_net_test`）。本机 MySQL/Docker 当前未启动，需启动 Docker Desktop 或提供测试库后执行 `cd server && npm test`。
- 新增测试覆盖：未登录 401、资料白名单、非法字段、跨用户/跨校隔离、状态返回、下载权限。

**前端**

- `node .workbuddy/smoke-test-dynamic.js`（JSDOM + fetch stub）更新后全绿。
- 手动/脚本线上验收 10 项：
  1. 未登录点下载 → 引导登录；登录后图片真题可下载；meta 条目按钮禁用并说明。
  2. 社区顶部版块标签切换、计数正确；发帖按钮打开弹窗；提交后提示待审核。
  3. 导航个人中心；资料编辑保存；我的上传/帖子状态正确。
  4. 上传后个人中心看到“待审核”；后台审核后变“已通过/未通过”。
  5. 首页顶部导航进入独立页面；开始浏览滚动位置不被导航遮挡。
  6. 前台/后台不再出现浏览量/下载量/点赞数。
  7. 游客只显示默认学校且不可切；登录用户显示并锁定本校。
  8. 公告卡片可点，详情弹层正常；后台公告增删改仍可用。
  9. `register.html?admin=1` 视觉明显不同；非管理员被拒；后台闸门跳该模式。
  10. 登录页顶部无多余可点链接；仅保留返回首页。

## 6. 部署

- 打新发布包 `v1.0.1-aliyun`（复用 `deploy/scripts/release.sh`）。
- 上传到隔离目录 → 校验 sha256 → 解压到 `/srv/lele/releases/v1.0.1-aliyun` → `npm ci --omit=dev` → 切 `current` → 重启 `lele-api`。
- 无数据库结构变更；部署前先 `mysqldump` 备份 `lele_db`。
- 静态文件通过 `current/web` 立即生效；Node 需重启。Nginx 配置不变。
- **阻塞**：服务器 SSH 密码 `lele2007` 当前被拒，部署前需用户提供新密码或 SSH 密钥。测试库同理。
- 部署后浏览器可能仍缓存旧 CSS/JS；版本查询串可规避。

## 7. 不在本轮范围

- 修改密码、头像上传。
- 驳回理由字段/后台填写。
- 真实示例真题文件生成（本轮仅在 UI 标注 meta-only）。
- 点赞、浏览量、真实下载统计功能。
- 版块由后台自定义。
- 公告标题/日期/富文本。
- 游客跨校浏览。
