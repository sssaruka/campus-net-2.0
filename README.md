# campus-net-2.0

校内网 2.0 · 网页版（纯静态部署 + 统一假后端，无需服务器）

## 架构

所有页面通过 `js/api.js`（假后端）读写数据：接口全部返回 Promise，内部用 localStorage
模拟数据库（`campus_net_2_db_v2`）与会话（`campus_net_2_session`）。日后接真后端时，
只需把 `api.js` 内部实现换成 `fetch('/api/...')`，页面代码零改动。

| 文件 | 作用 |
| --- | --- |
| `index.html` + `js/app.js` | 首页：公告 / 快捷入口 / 三大板块预览（一次 `api.site.home()` 拿全） |
| `paths.html` + `js/paths.js` | 企微导航列表页：分类浏览 + 关键词搜索 |
| `exams.html` + `js/exams.js` | 真题资源库：分类搜索 + 上传（图片实存 ≤1MB / 大文件仅登记）+ 登录下载 |
| `community.html` + `js/community.js` | 社区列表：登录发帖（先审后现）+ 实时搜索 + 版块筛选 |
| `post.html` + `js/post.js` | 帖子详情 + 回帖（即时可见） |
| `register.html` + `js/register.js` | 全站登录 / 注册（登录后回跳来源页） |
| `admin.html` + `js/admin.js` | 管理后台：审核队列 / 内容与用户管理 / 存储用量（需管理员） |
| `js/api.js` | ★ 统一假后端：数据 + 会话 + 全部异步接口 |
| `js/auth.js` | 全站会话助手：登录态导航栏 / 登录跳转 |

## 演示账号

| 角色 | 邮箱 | 密码 | 说明 |
| --- | --- | --- | --- |
| 管理员 | admin@campus.edu | admin12345 | 进后台审核内容 |
| 学生 | wang@demo.edu | 12345678 | 正常账号 |
| 学生（禁言） | zhao@demo.edu | 12345678 | 不能发帖/回帖 |
| 学生（封禁） | bad@demo.edu | 12345678 | 无法登录 |

## 核心流程

游客可浏览全部内容；登录后可上传真题、下载、发帖、回帖。
发帖与上传进入「待审核」，管理员在后台通过后前台可见；回帖即时可见。

## 本地运行

双击 `index.html` 直接打开，或运行 `启动服务器.bat`。
数据存于浏览器 localStorage（约 5MB 上限），清缓存后恢复演示种子数据。

## 测试

```
node .workbuddy/smoke-test-dynamic.js
```
