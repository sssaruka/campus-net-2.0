/* 校园网 2.0 种子库：两所演示学校 + 全角色账号 + 演示内容
   seed.js（命令行入口）与 admin 的「恢复默认数据」共用。
   依赖注入 hash/newTotp，便于测试提速与真实入口用强参数。 */
import { query } from '../src/db.js';

/* ---------------- 内容数据（源自旧 js/api.js 的 defaultDB） ---------------- */

const ANNOUNCE = [
  '新学期真题已上线，欢迎下载',
  '「场馆预约」路径已变更，点击查看新路径',
  '社区新增「失物招领」板块，捡到东西发这里'
];

const QUICK = [
  ['📝', '请假申请', '企业微信 → 学生事务服务 → 请假申请'],
  ['🔧', '宿舍报修', '企业微信 → 后勤服务 → 我要报修'],
  ['💳', '在线缴费', '企业微信 → 财务缴费 → 学费缴纳'],
  ['🏀', '场馆预约', '企业微信 → 场馆预约 → 羽毛球 / 篮球'],
  ['📜', '证明开具', '企业微信 → 证明服务 → 在校证明'],
  ['🪪', '校园卡挂失', '企业微信 → 校园卡 → 挂失'],
  ['📚', '图书续借', '企业微信 → 图书馆 → 借阅管理'],
  ['📊', '成绩查询', '企业微信 → 教务服务 → 我的成绩']
];

const PATHS = [
  ['学生请假申请', '企业微信 → 工作台 → 学生事务服务 → 请假申请', '教务学习', 2300, 'online', '2026-10-12'],
  ['宿舍设施报修', '企业微信 → 工作台 → 后勤服务 → 我要报修', '生活服务', 1800, 'online', '2026-10-09'],
  ['学费 / 住宿费缴纳', '企业微信 → 工作台 → 财务缴费 → 学费缴纳', '缴费报销', 1500, 'online', '2026-10-05'],
  ['体育馆场地预约', '企业微信 → 工作台 → 场馆预约 → 羽毛球 / 篮球', '场馆预约', 1200, 'online', '2026-10-15'],
  ['在校证明开具', '企业微信 → 工作台 → 证明服务 → 在校证明', '证明服务', 986, 'online', '2026-09-28'],
  ['一卡通充值', '企业微信 → 工作台 → 校园卡 → 卡片充值', '生活服务', 640, 'offline', '2026-09-20']
];

const CATEGORIES = ['高等数学', '数据结构', '大学英语', '线性代数',
  '概率论与数理统计', '大学物理', 'C 语言程序设计', '计算机网络'];

/* [title, course, category, term, uploader昵称, downloads, likes, status, visible, kind, name, size] */
const EXAMS_UNIV = [
  ['2025-2026 学年第一学期期末试卷', '高等数学 A（一）', '高等数学', '2025-2026 第一学期', '李同学', 356, 128, 'approved', 1, 'meta', '高数期末卷.png', 1024],
  ['2024-2025 学年第二学期期末试卷', '数据结构', '数据结构', '2024-2025 第二学期', '李同学', 298, 102, 'approved', 1, 'meta', '数据结构期末卷.pdf', 2048000],
  ['2024-2025 学年第一学期期末试卷', '大学英语（四）', '大学英语', '2024-2025 第一学期', '郑同学', 271, 95, 'approved', 1, 'meta', '大学英语四.pdf', 1536000],
  ['2024-2025 学年第一学期期末试卷', '线性代数', '线性代数', '2024-2025 第一学期', '李同学', 233, 88, 'approved', 1, 'meta', '线代期末卷.pdf', 1800000],
  ['2023-2024 学年期末回忆版（含答案）', '大学物理（二）', '大学物理', '2023-2024 第二学期', '李同学', 0, 0, 'pending', 0, 'meta', '大物回忆版.pdf', 2500000],
  ['计算机网络期中测验扫描件', '计算机网络', '计算机网络', '2025-2026 第一学期', '郑同学', 0, 0, 'pending', 0, 'meta', '计网期中.jpg', 2048],
  ['概率论历年卷（清晰扫描）', '概率论与数理统计', '概率论与数理统计', '2024-2025 第二学期', '李同学', 156, 61, 'approved', 0, 'meta', '概率论历年卷.pdf', 2200000]
];

const EXAMS_DEMO = [
  ['2025-2026 高数期末真题', '高等数学 B', '高等数学', '2025-2026 第一学期', '王同学', 88, 40, 'approved', 1, 'meta', '高数B.pdf', 1200000],
  ['数据结构历年卷合集', '数据结构', '数据结构', '2024-2025 第二学期', '王同学', 0, 0, 'pending', 0, 'meta', '合集.zip', 5000000]
];

/* [board, title, content, meta, author, status, 分钟前, [[回帖人, 内容, 分钟前]]] */
const POSTS_UNIV = [
  ['学习交流', '数据结构期末复习经验分享', '把历年卷刷了两遍，重点在树和图的手写算法题，附复习提纲，需要的留言。', '经验分享', '李同学', 'approved', 1620, [
    ['郑同学', '求提纲！', 1200], ['李同学', '感谢分享，已收藏。', 1080], ['李同学', '链表反转考了手写代码。', 900]]],
  ['学习交流', '挑战杯组队，求小程序方向队友', '已有两人（产品 + 后端），缺前端和设计，选题方向小程序，有兴趣联系。', '组队互助', '郑同学', 'approved', 3000, []],
  ['二手交易', '九成新自行车（毕业甩卖）', '女生山地车，骑行不到一年，刹车灵敏，送车锁。自提在南苑宿舍。', '¥120', '李同学', 'approved', 10, [
    ['郑同学', '能刀 100 吗？', 8], ['李同学', '110 交个朋友，明天就可以看车。', 5]]],
  ['二手交易', '高数课本 + 习题册全套', '同济版高数上下册 + 习题全解，有少量笔记，15 元打包。', '¥15', '李同学', 'approved', 180, []],
  ['失物招领', '【拾物】南苑食堂捡到校园卡一张', '中午在南苑食堂二楼捡到一张校园卡，已交给食堂阿姨，失主可以去认领。', '待认领', '李同学', 'approved', 30, []],
  ['学习交流', '大二选课建议求教（附培养方案）', '想走后端方向，选分布式数据库还是编译原理？', '课程问答', '李同学', 'pending', 60, []]
];

const POSTS_DEMO = [
  ['二手交易', 'Kindle Paperwhite 4', '95 新，无划痕，带原装保护套和充电线，350 出。', '¥350', '王同学', 'approved', 60, []],
  ['失物招领', '【寻物】蓝色保温杯，落在一教', '昨晚在一教 305 上完自习，落了一个蓝色保温杯，有捡到的同学万分感谢！', '寻找中', '张同学', 'approved', 120, []],
  ['失物招领', '【拾物】图书馆四楼捡到 AirPods', '图书馆四楼靠窗座位捡到一只 AirPods（右耳），描述特征私聊。', '待认领', '陈同学', 'approved', 1560, []],
  ['学习交流', '代考、包过，加微信详聊', '违规广告帖。', '违规内容', '可疑账号', 'banned', 180, []],
  ['二手交易', '转让电动车（八成新）', '续航 40km，带发票，毕业低价转。', '¥800', '张同学', 'pending', 20, []]
];

/* ---------------- 落库辅助 ---------------- */

async function addSchool(code, name, domain) {
  const [r] = await query(
    `INSERT INTO schools (code,name,email_domain) VALUES (?,?,?)`, [code, name, domain]);
  return r.insertId;
}

async function addUser(sid, u, deps) {
  const [r] = await query(
    `INSERT INTO users (school_id,name,nickname,email,password_hash,sid,college,
       degree,year,role,status,totp_secret,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?, DATE_SUB(NOW(), INTERVAL ? DAY))`,
    [sid, u.nickname, u.nickname, u.email, await deps.hash(u.password),
     u.sid || '', u.college || '', u.degree || '本科', u.year || '2024',
     u.role || 'student', u.status || 'normal', u.totpCipher || null, u.days || 200]);
  return r.insertId;
}

export async function reseedSchoolContent(sid) {
  await query(`DELETE FROM replies WHERE post_id IN (SELECT id FROM posts WHERE school_id=?)`, [sid]);
  await query(`DELETE FROM posts WHERE school_id=?`, [sid]);
  await query(`DELETE FROM exams WHERE school_id=?`, [sid]);
  await query(`DELETE FROM paths WHERE school_id=?`, [sid]);
  await query(`DELETE FROM quick_links WHERE school_id=?`, [sid]);
  await query(`DELETE FROM announcements WHERE school_id=?`, [sid]);
  await query(`DELETE FROM categories WHERE school_id=?`, [sid]);

  for (let i = 0; i < ANNOUNCE.length; i++)
    await query(`INSERT INTO announcements (school_id,content,order_num) VALUES (?,?,?)`,
      [sid, ANNOUNCE[i], i + 1]);
  for (let i = 0; i < QUICK.length; i++) {
    const [icon, name, route] = QUICK[i];
    await query(
      `INSERT INTO quick_links (school_id,icon,name,route,order_num,enabled) VALUES (?,?,?,?,?,1)`,
      [sid, icon, name, route, i + 1]);
  }

  for (const [name, route, category, views, status, updated] of PATHS)
    await query(
      `INSERT INTO paths (school_id,name,route,url,category,views,status,updated)
       VALUES (?,?,?,'',?,?,?,?)`,
      [sid, name, route, category, views, status, updated]);
  for (const c of CATEGORIES)
    await query(`INSERT INTO categories (school_id,name) VALUES (?,?)`, [sid, c]);

  const [users] = await query(
    `SELECT id, nickname FROM users WHERE school_id=? ORDER BY id`, [sid]);
  const byName = Object.fromEntries(users.map(u => [u.nickname, u.id]));

  const examSets = sid === 1 ? EXAMS_UNIV : EXAMS_DEMO;
  for (const [title, course, category, term, uploader, dl, likes, status, visible, kind, fname, size] of examSets) {
    /* 14 个参数位 + file_path 固定 NULL + date 取 30 天前 */
    await query(
      `INSERT INTO exams (school_id,title,course,category,term,uploader_id,uploader,
         downloads,likes,status,visible,file_kind,file_name,file_size,file_path,date)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,DATE_SUB(CURDATE(), INTERVAL 30 DAY))`,
      [sid, title, course, category, term, byName[uploader] || users[0].id, uploader,
       dl, likes, status, visible, kind, fname, size]);
  }

  const postSets = sid === 1 ? POSTS_UNIV : POSTS_DEMO;
  for (const [board, title, content, meta, author, status, minsAgo, replies] of postSets) {
    const [pr] = await query(
      `INSERT INTO posts (school_id,board,title,content,meta,author_id,author,status,created_at)
       VALUES (?,?,?,?,?,?,?,?, DATE_SUB(NOW(), INTERVAL ? MINUTE))`,
      [sid, board, title, content, meta, byName[author] || users[0].id, author, status, minsAgo]);
    for (const [replier, content2, mins] of replies)
      await query(
        `INSERT INTO replies (post_id,author_id,author,content,created_at)
         VALUES (?,?,?,?, DATE_SUB(NOW(), INTERVAL ? MINUTE))`,
        [pr.insertId, byName[replier] || users[0].id, replier, content2, mins]);
  }
}

/* ---------------- 全量播种 ---------------- */

export async function seedAll(deps) {
  /* 清库（幂等） */
  await query(`DELETE FROM replies`);
  await query(`DELETE FROM posts`);
  await query(`DELETE FROM exams`);
  await query(`DELETE FROM paths`);
  await query(`DELETE FROM quick_links`);
  await query(`DELETE FROM announcements`);
  await query(`DELETE FROM categories`);
  await query(`DELETE FROM sessions`);
  await query(`DELETE FROM users`);
  await query(`DELETE FROM schools`);

  const univ = await addSchool('univ', '示范大学', 'campus.edu');
  const demo = await addSchool('demo', '演示学院', 'demo.edu');

  const printed = { admins: [] };
  const mkTotp = () => {
    const t = deps.newTotp();
    return t;
  };

  /* 平台超管 */
  const superT = mkTotp();
  await addUser(null, { nickname: '平台超管', email: 'super@platform.edu.cn',
    password: 'super123456', role: 'super', status: 'normal', totpCipher: superT.cipher }, deps);
  printed.admins.push({ email: 'super@platform.edu.cn', secret: superT.secret });

  /* 示范大学 */
  const admT = mkTotp();
  await addUser(univ, { nickname: '郑同学', email: 'admin@campus.edu',
    password: 'admin12345', role: 'admin', status: 'normal', totpCipher: admT.cipher,
    sid: '2024010101', college: '计算机学院', degree: '本科', year: '2024' }, deps);
  printed.admins.push({ email: 'admin@campus.edu', secret: admT.secret });
  await addUser(univ, { nickname: '李同学', email: 'li@campus.edu',
    password: '12345678', status: 'normal', sid: '2024010235',
    college: '软件学院', degree: '本科', year: '2024' }, deps);

  /* 演示学院 */
  const dAdmT = mkTotp();
  await addUser(demo, { nickname: '演示管理员', email: 'demo-admin@demo.edu',
    password: 'admin12345', role: 'admin', status: 'normal', totpCipher: dAdmT.cipher }, deps);
  printed.admins.push({ email: 'demo-admin@demo.edu', secret: dAdmT.secret });
  await addUser(demo, { nickname: '王同学', email: 'wang@demo.edu', password: '12345678',
    status: 'normal', sid: '2024020788', college: '电子信息学院' }, deps);
  await addUser(demo, { nickname: '张同学', email: 'zhang@demo.edu', password: '12345678',
    status: 'normal', sid: '2024050342', college: '机械学院', year: '2025' }, deps);
  await addUser(demo, { nickname: '陈同学', email: 'chen@demo.edu', password: '12345678',
    status: 'normal', sid: '2024031120', college: '数学学院' }, deps);
  await addUser(demo, { nickname: '赵同学', email: 'zhao@demo.edu', password: '12345678',
    status: 'muted', sid: '2024031121', college: '数学学院' }, deps);
  await addUser(demo, { nickname: '可疑账号', email: 'bad@demo.edu', password: '12345678',
    status: 'banned', sid: '2024999001', college: '—', days: 29 }, deps);
  await addUser(demo, { nickname: '待审同学', email: 'pending@demo.edu', password: '12345678',
    status: 'pending', days: 1 }, deps);

  await reseedSchoolContent(univ);
  await reseedSchoolContent(demo);
  return printed;
}
