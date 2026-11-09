# 校园网 2.0 · 三大板块动态化设计文档

日期：2026-11-09
状态：已与需求方逐节确认

## 1. 背景与目标

校内网 2.0 目前是纯静态站：首页三栏（企微路径导航 / 真题资源库 / 校园社区）从 localStorage 渲染预置数据，但「全部 →」「进入 →」「＋ 上传真题」等入口全是死链接；注册页与社区练习页各自用独立的 localStorage key 存数据；后台 `admin.html` 只管理自己那份数据，与用户操作完全脱节。

本轮目标：**把企微导航、真题资源库、校园社区变成实际可用的功能**——全站统一账号、真实的功能页、完整的「提交 → 审核 → 可见」闭环，同时保持纯静态部署（双击 `index.html` 或本地服务器均可运行）。

## 2. 已确认的决策

| 决策点 | 结论 |
| --- | --- |
| 部署形态 | 纯静态 + 假后端：`api.js` 模拟全部接口（Promise + 模拟延迟），日后换真后端只改 `api.js` 内部 |
| 账号体系 | 全站统一注册/登录；游客只读（浏览/搜索），写操作（上传/下载/发帖/回帖）需登录 |
| 真题文件 | 图片实存（FileReader 转 base64，单张 ≤1MB，总量 ≈4MB）；PDF 等大文件仅登记元信息（文件名+大小），卡片明确标注 |
| 社区深度 | 发帖 + 浏览 + 实时搜索 + 版块筛选 + 回帖；不做点赞/收藏/举报/交易状态 |
| 企微导航 | 完整列表页（分类浏览 + 关键词搜索）；不做详情页（路径一行文本即可说清） |
| 个人中心 | 本轮不做 |
| 后台 | 统一数据层；用户提交真实进入审核队列，审核通过后前台可见 |
| 旧代码 | `data.js` 与 `mock-api.js` 职责并入 `api.js` 后删除；`docs/代码从零讲起.docx` 中讲 data.js 的章节会过时，后续另行更新教程 |
| 发帖审核 | 帖子先审后现（发帖后进待审核队列，提示「已提交，待审核」）；回帖不审核、立即显示，管理员可删 |
| 用户状态闸门 | 禁言：不能发帖/回帖（明确提示）；封禁：登录直接拒绝；未登录写操作：返回统一错误，前端引导去登录页 |

## 3. 架构

### 3.1 文件布局（新 / 改）

```
campus-net-2.0/
├── index.html        改：三栏走 API，入口链到新页面，导航栏显示登录态
├── paths.html        新：企微导航列表页（分类浏览 + 关键词搜索）
├── exams.html        新：真题资源库（分类筛选 + 搜索 + 上传 + 预览/下载）
├── community.html    升级：全站社区列表页（发帖需登录）
├── post.html         新：帖子详情 + 回帖（post.html?id=xxx）
├── register.html     升级：全站登录/注册页（现有练习成果直接演进）
├── admin.html / admin.js
│                     改：走统一 API；非管理员账号进入则全页拦截
├── js/
│   ├── api.js        新 ★ 核心：统一假后端（取代 data.js + mock-api.js）
│   ├── auth.js       新：会话助手（当前用户 / 登录跳转 / 导航栏渲染）
│   ├── app.js        改：首页改走 API
│   ├── paths.js      新：导航页逻辑
│   ├── exams.js      新：真题库逻辑
│   ├── community.js  改：改走 API
│   ├── post.js       新：帖子详情逻辑
│   ├── register.js   改：登录成功后跳回来源页（?redirect=）
│   └── admin.js      改：走 API
├── css/style.css     改：新页面样式，沿用现有雾蓝主题变量
└── .workbuddy/smoke-test-dynamic.js
                      改：保留原验收点，新增全链路用例
```

删除：`js/data.js`、`js/mock-api.js`（职责并入 `api.js`）。

### 3.2 技术约束

- ES5、IIFE、无构建工具、无框架，风格与现有代码一致
- 双击 `index.html`（file://）与本地服务器两种方式都能运行
- 页面代码只调 `api.*`，不直接读写 localStorage（`auth.js` 只经 `api.auth.*` 操作会话）
- 会话与数据库分离：数据库存 `campus_net_2_db_v2`，会话（模拟 token）单独存 `campus_net_2_session`

## 4. 数据模型

一个 localStorage key 当数据库：`campus_net_2_db_v2`。旧 key（`campus_net_2_db_v1`、`campus_net_2_users`、`campus_net_2_reg_user`、`campus_net_2_community_v1`）不做迁移，首次运行用种子数据重新播种；种子内容 = 现有 `defaultDB()` 的数据 + 路径补 `category` 分类字段 + 预置管理员账号。

```js
{
  version: 2,
  users: [{ id, nickname, email, password, degree, year,
            role: 'student' | 'admin',
            status: '正常' | '禁言' | '封禁', join }],
  paths: [{ id, name, route, url, category, views, status: 'online'|'offline', updated }],
  exams: [{ id, title, course, category, term, uploaderId, uploader, downloads, likes,
            status: 'pending' | 'approved' | 'rejected', visible, date,
            file: { kind: 'image' | 'meta', name, size, dataUrl? } }],  // dataUrl 仅 image；visible 为后台「前台展示开关」
  posts: [{ id, board, title, content, authorId, author,
            status: 'pending' | 'approved' | 'banned', createdAt,
            replies: [{ id, authorId, author, content, createdAt }] }],
  announce: [...],       // 沿用现有
  quick: [...],          // 沿用现有
  categories: [...]      // 真题分类字典，沿用现有
}
```

说明：
- 回帖数不单独存，由 `replies.length` 派生
- `exams.file.kind === 'meta'` 表示仅登记元信息（无 `dataUrl`），前台卡片标注「仅登记」
- 密码仍为演示明文存储（保持现有教学定位，代码注释声明真实项目必须服务端哈希）；换真后端时一并解决

## 5. API 设计

所有接口返回 Promise，成功 `{ ok: true, data }`，失败 `{ ok: false, message }`；内部统一 300–600ms 随机延迟。

| 分组 | 接口 | 权限 | 行为 |
| --- | --- | --- | --- |
| auth | `register(data)` | 公开 | 邮箱查重、写入用户表（role=student, status=正常）、自动建立会话 |
| auth | `login(data)` | 公开 | 核对账密；封禁账号拒绝登录 |
| auth | `logout()` | 登录用户 | 清除会话 |
| auth | `me()` | 公开 | 返回当前用户或 null（含角色、状态） |
| paths | `list({keyword, category})` | 公开 | 只返回 status=online；匹配 name/route |
| exams | `list({keyword, category})` | 公开 | 只返回 approved 且 visible；匹配 title/course |
| exams | `upload({title, course, term, file})` | 需登录 | 必须选择文件；图片（jpg/png/webp，≤1MB）实存 dataUrl；其他类型仅存元信息；一律进入 pending |
| exams | `download(id)` | 需登录 | downloads+1；image 返回 dataUrl 与文件名，meta 返回说明标记 |
| posts | `list({keyword, board})` | 公开 | 只返回 approved；匹配 title/content |
| posts | `get(id)` | 公开 | 返回帖子 + 回帖；不存在/被封禁返回失败 |
| posts | `create({board, title, content})` | 需登录、非禁言 | 进入 pending |
| posts | `reply(id, {content})` | 需登录、非禁言 | 立即追加，立即可见 |
| admin | `reviewExam(id, pass)` / `reviewPost(id, pass)` | 需管理员 | 审核真题/帖子（通过→可见，驳回→不可见） |
| admin | `moderatePost(id, action)` | 需管理员 | 帖子封禁 / 恢复 / 删除（对应现有后台「校园社区」模块） |
| admin | `deleteReply(postId, replyId)` | 需管理员 | 删除违规回帖（回帖不审核、可删） |
| admin | `toggleExamVisible(id)` | 需管理员 | 已通过真题的前台展示开关（下架/重新展示，不丢审核状态） |
| admin | 路径增删改/上下架、快捷入口、公告、分类字典 | 需管理员 | 对应现有后台模块 |
| admin | `banUser(id)` / `muteUser(id)` / `unban` / 角色调整 | 需管理员 | 用户状态与角色管理 |
| admin | `stats()` / `storageUsage()` | 需管理员 | 概览统计；localStorage 用量估算 |

权限校验全部在 API 层完成（会话不存在→「请先登录」；role≠admin→「需要管理员权限」；禁言→「账号已被禁言」），页面只负责展示 message 并引导。

## 6. 页面交互

### 6.1 `paths.html` 企微导航列表页
- 分类标签（全部 + 数据中的分类）+ 搜索框（input 事件实时过滤 + 300ms 防抖，trim 处理）
- 每行展示完整路径文本、浏览量、更新时间；有条目 `url` 时可点直达链接
- 空结果→「没找到相关路径」；加载期→「加载中…」

### 6.2 `exams.html` 真题资源库
- 分类标签 + 搜索（防抖）；卡片：标题、科目、学期、上传者、下载量、点赞数
- 「＋ 上传真题」：未登录→带 redirect 跳登录页；已登录→表单弹层（科目下拉来自 categories、学期、标题、文件选择）
  - 未选文件→提示「请先选择文件」；图片（jpg/png/webp）→ FileReader 转 base64 实存；图片超 1MB→报错「图片过大，请压缩到 1MB 以内后重试」；非图片类型（pdf/zip 等）→ 仅登记文件名与大小并标注「仅登记」
  - 提交→按钮禁用「上传中…」→成功提示「已提交，待管理员审核」
- 卡片点击→详情弹层：图片显示大图预览；下载按钮（需登录）→图片真题触发浏览器下载，元信息真题显示说明；下载量 +1

### 6.3 `community.html` + `post.html` 社区
- 列表页保留现有练习页全部能力（发帖表单、实时搜索、版块筛选、空状态、防抖、map+模板字符串渲染）
- 升级：发帖需登录（表单上方显示当前用户或「去登录」链接）；发帖成功→提示「已提交，待管理员审核」，列表不立即变化
- 列表项点击→`post.html?id=xxx`：帖子全文（保留换行）+ 回帖列表 + 回帖框
- 回帖立即上墙、回复数 +1；帖子不存在→「帖子不存在或已被删除」；禁言用户回帖→显示提示

### 6.4 `register.html` 登录/注册
- 保留现有全部练习行为（5 项校验、错误实时消失、焦点跳转、防连点、选项卡、👁 切换、localStorage 恢复昵称）
- 升级：注册/登录成功后，有 `?redirect=` 则短暂提示后自动跳回，否则回首页
- 登录框下方注明预置管理员账号（`admin@campus.edu` / `admin12345`），方便演示后台

### 6.5 `index.html` 首页
- 三栏与公告、快捷入口改走 API（游客视角）；「全部 →」「进入 →」链到 paths/exams/community
- 「＋ 上传真题」未登录先去登录页；顶部全站搜索保持三栏联合过滤
- 导航栏由 `auth.js` 统一渲染：未登录显示「注册 / 登录」，已登录显示「你好，昵称 + 退出」

### 6.6 `admin.html` 后台
- 打开时走 `api.admin.*` 校验；非管理员→全页遮罩「请用管理员账号登录」+ 跳登录页按钮
- 真题/帖子审核队列为用户真实提交内容；模块操作（路径、快捷入口、公告、分类、用户管理）全部走 API
- 概览页新增「存储用量」进度条（已用 / ≈5MB，>80% 变橙），「恢复默认数据」重置为新种子

## 7. 错误处理与容量边界

- API 内部 `try/catch` localStorage 读写；`QuotaExceededError`→「存储空间已满，请联系管理员清理」；用量 >80% 时后台概览预警
- 图片超 1MB→明确报错引导压缩；非图片类型→元信息登记（见 6.2）；提交中按钮禁用防连点；每个 API 延迟期 UI 必有 loading 态
- 所有用户内容渲染前过 `esc()` 转义（防 XSS）；帖子/回帖正文 `white-space: pre-line` 保留换行
- 时区无关：时间统一存 `Date.now()` 毫秒数，展示层格式化（刚刚 / x 分钟前 / MM-DD）

## 8. 测试

- 扩展 `.workbuddy/smoke-test-dynamic.js`（JSDOM）：原有 T1–T4 验收点全部保留，新增：
  - auth：注册→登录→新 DOM 恢复会话→封禁拒绝登录→禁言不能发帖→非管理员进后台被拦
  - paths：分类过滤 + 关键词搜索 + 空结果
  - exams：图片上传（小 base64）→ 后台通过 → 前台可见 → 下载计数 +1；超 1MB 图片被拒；非图片类型走元信息登记
  - community：发帖→待审核（列表不变）→ 后台通过 → 可见；回帖即时上墙；T2/T3 教学验收点在新 API 下复测
- 手动验收：本地起服务器完整走一遍闭环（注册→登录→上传→后台审核→前台可见→下载/回帖→退出登录）

## 9. 本轮明确不做

个人中心（我的发布/收藏/通知）、点赞/收藏/举报、二手交易已售标记、失物招领状态流转、企微导航详情页与纠错反馈、找回密码、真实文件服务器、AI 问答。

## 10. 换真后端的迁移路径

`api.js` 对外接口签名不变，内部把 localStorage 读写替换为 `fetch('/api/...')` 调用即可；页面代码零改动。届时顺带解决：密码服务端哈希、会话 token 化、文件落盘存储。
