# campus-net-2.0

校内网 2.0 · 网页版（多校 SaaS：nginx + Express + MySQL 8 真后端）

## 架构

```
浏览器 ─ nginx :80（唯一公网入口）
         ├─ /          → 静态站（html/css/原生 js，无框架无构建）
         ├─ /uploads/  → 已审核真题图片（按校分目录）
         └─ /api/      → Express（127.0.0.1:3000，pm2 守护）
                          └─ mysql2 → MySQL 8（127.0.0.1:3306）
```

三大特性：**多校数据隔离**（注册绑校 + dao 层强制 school_id，前台不可切换）、**管理员 TOTP 双因素登录**（「腾讯身份验证器」小程序）、**注册审核制**（pending 不能登录，校管通过/驳回）。

| 目录 | 作用 |
| --- | --- |
| `*.html + js/` | 前端 8 页；`js/api.js` 是唯一数据门面（fetch），页面不碰后端细节 |
| `server/` | Express 后端：`src/routes`（业务+权限）→ `src/dao`（纯 SQL）；`scripts/seed.js` 播种；`test/` 87 个接口测试 |
| `deploy/` | nginx 站点配置 + pm2 配置（部署手册见 `docs/deploy.md`） |
| `docs/` | 需求文档 / 架构设计 / 实施计划 / 部署手册 |

## 演示账号（种子）

| 学校 | 角色 | 邮箱 | 密码 | 说明 |
| --- | --- | --- | --- | --- |
| 平台 | 超管 | super@platform.edu.cn | super123456 | 建校/任命校管/重置令牌 |
| 中山大学 | 校管 | admin@campus.edu | admin12345 | 本校后台（两段式登录） |
| 中山大学 | 学生 | li@campus.edu | 12345678 | 正常账号 |
| 华南理工大学 | 校管 | demo-admin@demo.edu | admin12345 | 本校后台（两段式登录） |
| 华南理工大学 | 学生 | wang@demo.edu | 12345678 | 正常账号 |
| 华南理工大学 | 禁言 | zhao@demo.edu | 12345678 | 不能发帖/回帖 |
| 华南理工大学 | 封禁 | bad@demo.edu | 12345678 | 无法登录 |
| 华南理工大学 | 待审核 | pending@demo.edu | 12345678 | 演示注册审批流 |

管理员登录第二步需「腾讯身份验证器」动态口令；绑定密钥在 `npm run seed` 时打印（仅一次）。

## 核心流程

游客固定浏览默认学校（中山大学），学校不可手动切换；注册时选择学校并绑定账号 → 校管审批 → 登录；发帖/上传先审后现；回帖即时可见；
封禁/学校停用即时踢线；跨校数据互不可见（列表/详情/下载/后台/文件目录全链路）。

## 本地开发

```bash
# 1) 准备 MySQL 8（本机安装或 Docker）
docker run -d --name campus-mysql -p 127.0.0.1:3306:3306 \
  -e MYSQL_ROOT_PASSWORD=rootcampus -e MYSQL_USER=campus_app \
  -e MYSQL_PASSWORD=campus_dev_2026 -e MYSQL_DATABASE=campus_net \
  mysql:8 --character-set-server=utf8mb4 --collation-server=utf8mb4_0900_ai_ci
docker exec campus-mysql mysql -uroot -prootcampus -e \
  "CREATE DATABASE campus_net_test CHARACTER SET utf8mb4; \
   GRANT ALL ON campus_net_test.* TO 'campus_app'@'%';"

# 2) 后端
cd server && npm install
cp .env.example .env           # 按需改密钥；.env.test 指向测试库
npm run seed                   # 播种 + 打印管理员 TOTP 绑定密钥
npm start                      # 127.0.0.1:3000

# 3) 浏览器打开 http://127.0.0.1:3000 即可
#    开发模式下 Express 同时服务静态页与 /uploads（生产由 nginx 接管），
#    静态页与 API 同源，勿用 file:// 或其他端口打开（/api 会不可达）。
```

## 测试

```bash
cd server && npm test                      # 87 个接口测试（连 campus_net_test 库）
node .workbuddy/smoke-test-dynamic.js      # 前端冒烟 66 项（JSDOM + fetch stub）
```

## 部署

见 `docs/deploy.md`（Ubuntu 从零到上线，含 HTTPS 与每日备份）。
