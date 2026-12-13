/* ============================================================
   校园网 2.0 首页脚本（v2：数据来自 api.site.home）
   一次接口拿全首页数据，本地过滤渲染；搜索三栏联动
   ============================================================ */
(function () {
  'use strict';

  var state = {
    keyword: '', board: '全部',
    boards: ['全部', '二手交易', '失物招领', '学习交流'],
    announce: [], quick: [], categories: [],
    paths: [], exams: [], posts: []
  };

  var CAT_CLASS = ['tag-blue', 'tag-green', 'tag-purple', 'tag-orange'];

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function match(keyword, fields) {
    if (!keyword) return true;
    var k = keyword.toLowerCase();
    return fields.join(' ').toLowerCase().indexOf(k) > -1;
  }
  function catClass(name) {
    var i = state.categories.indexOf(name);
    if (i < 0) i = (name || '').length;
    return CAT_CLASS[i % CAT_CLASS.length];
  }
  function timeAgo(ts) {
    var diff = Math.floor((Date.now() - ts) / 1000);
    if (diff < 60) return '刚刚';
    if (diff < 3600) return Math.floor(diff / 60) + ' 分钟前';
    var d = new Date(ts);
    var mm = (d.getMonth() + 1 < 10 ? '0' : '') + (d.getMonth() + 1);
    var dd = (d.getDate() < 10 ? '0' : '') + d.getDate();
    return d.getFullYear() === new Date().getFullYear() ? mm + '-' + dd : d.getFullYear() + '-' + mm + '-' + dd;
  }
  var repliesOf = function (t) { return t.replies ? t.replies.length : 0; };

  /* ---------- ① 快捷入口（侧栏宫格） ---------- */
  function renderQuick() {
    var box = document.getElementById('quickItems');
    if (!state.quick.length) {
      box.innerHTML = '<span class="mini-extra">后台未配置快捷入口</span>';
      return;
    }
    box.innerHTML = state.quick.map(function (q) {
      return '<a class="quick-item" href="paths.html" title="' + esc(q.route || q.name) + '">' +
             '<span class="qi-icon">' + esc(q.icon || '🔗') + '</span>' +
             '<span>' + esc(q.name) + '</span></a>';
    }).join('');
  }

  /* ---------- ② 公告大卡 ---------- */
  function openAnnounce(title, html) {
    document.getElementById('announceModalTitle').textContent = title;
    document.getElementById('announceModalBody').innerHTML = html;
    document.getElementById('announceModal').classList.add('show');
  }

  function renderAnnounce() {
    var box = document.getElementById('announceCards');
    if (!box) return;
    if (!state.announce.length) {
      box.innerHTML = '<div class="ann-card"><span class="ann-head"><span>📢 最新公告</span></span><p>暂无公告</p></div>';
      return;
    }
    box.innerHTML = state.announce.slice(0, 3).map(function (t, i) {
      return '<button type="button" class="ann-card" data-ann="' + i + '">' +
               '<span class="ann-head"><span>📢 最新公告</span></span>' +
               '<p>' + esc(t) + '</p>' +
               '<span class="ann-more">查看详情 →</span>' +
               '<span class="ann-num">0' + (i + 1) + '</span>' +
             '</button>';
    }).join('') + (state.announce.length > 3
      ? '<button type="button" class="ann-all" id="announceAll">查看全部公告</button>' : '');

    Array.prototype.forEach.call(box.querySelectorAll('[data-ann]'), function (btn) {
      btn.onclick = function () {
        var i = Number(btn.getAttribute('data-ann'));
        openAnnounce('最新公告', '<p>' + esc(state.announce[i]) + '</p>');
      };
    });
    var all = document.getElementById('announceAll');
    if (all) all.onclick = function () {
      openAnnounce('全部公告', state.announce.map(function (t) {
        return '<p class="ann-detail-item">• ' + esc(t) + '</p>';
      }).join(''));
    };
  }

  /* ---------- ③ 企微路径 ---------- */
  function renderPaths() {
    var list = state.paths
      .filter(function (p) { return match(state.keyword, [p.name, p.route]); })
      .slice(0, 5);

    document.getElementById('pathList').innerHTML = list.length
      ? list.map(function (p) {
          return '<li><a class="mini-item" href="paths.html">' +
                 '<span class="mini-main">' +
                   '<span class="mini-title">' + esc(p.name) + '</span>' +
                   '<span class="mini-sub">' + esc(p.route) + '</span>' +
                 '</span>' +
                 '<span class="mini-extra">' + esc(p.category || '') + '</span>' +
                 '</a></li>';
        }).join('')
      : '<li class="mini-empty">暂无匹配的路径</li>';
  }

  /* ---------- ④ 真题资源 ---------- */
  function renderExams() {
    var list = state.exams
      .filter(function (e) { return match(state.keyword, [e.course, e.title, e.category, e.term]); })
      .slice(0, 5);

    document.getElementById('examList').innerHTML = list.length
      ? list.map(function (e) {
          return '<li><a class="mini-item" href="exams.html">' +
                 '<span class="mini-main">' +
                   '<span class="tag ' + catClass(e.category) + '">' + esc(e.course || e.category) + '</span>' +
                   '<span class="mini-sub">' + esc(e.term) + ' · ' + esc(e.uploader) + '</span>' +
                 '</span>' +
                 '<span class="mini-extra">' + (e.file && e.file.kind === 'image' ? '可下载' : '仅登记') + '</span>' +
                 '</a></li>';
        }).join('')
      : '<li class="mini-empty">暂无匹配的资源</li>';

    document.getElementById('examCats').innerHTML = state.categories.slice(0, 6).map(function (c) {
      return '<a href="exams.html" class="tag ' + catClass(c) + '">' + esc(c) + '</a>';
    }).join('');
  }

  /* ---------- ⑤ 校园社区 ---------- */
  function renderPosts() {
    document.getElementById('boardTabs').innerHTML = state.boards.map(function (b) {
      return '<button type="button" class="board-tab' + (b === state.board ? ' active' : '') + '">' + esc(b) + '</button>';
    }).join('');

    var list = state.posts
      .filter(function (t) { return state.board === '全部' || t.board === state.board; })
      .filter(function (t) { return match(state.keyword, [t.title, t.author, t.board, t.meta]); })
      .slice(0, 4);

    document.getElementById('postList').innerHTML = list.length
      ? list.map(function (t) {
          return '<li><a class="post-card" href="post.html?id=' + encodeURIComponent(t.id) + '">' +
                   '<div class="post-top">' +
                     '<span class="post-avatar">' + esc(String(t.author || '匿').slice(0, 1)) + '</span>' +
                     '<span class="post-author">' + esc(t.author) + ' · ' + esc(t.board) + '</span>' +
                     '<span class="post-time">' + timeAgo(t.createdAt) + '</span>' +
                   '</div>' +
                   '<div class="post-title">' + esc(t.title) + '</div>' +
                   '<div class="post-meta">' + (t.meta ? esc(t.meta) + ' · ' : '') + repliesOf(t) + ' 回帖</div>' +
                 '</a></li>';
        }).join('')
      : '<li class="mini-empty">暂无匹配的帖子</li>';

    Array.prototype.forEach.call(document.querySelectorAll('.board-tab'), function (btn) {
      btn.onclick = function () { state.board = btn.textContent; renderPosts(); };
    });
  }

  /* ---------- ⑥ Banner 轮播（首尾克隆，始终向同一方向翻页） ---------- */
  function initBanner() {
    var banner = document.getElementById('banner');
    var track = document.getElementById('bannerTrack');
    var dotsBox = document.getElementById('bannerDots');
    if (!banner || !track || !track.children.length) return;

    var total = track.children.length;

    /* 首尾各克隆一张：最后一张翻过去后“继续向左”进入克隆的第 1 张，
       再瞬间无动画跳回真实第 1 张 —— 视觉上就是同一方向无限循环 */
    track.appendChild(track.children[0].cloneNode(true));
    track.insertBefore(track.children[total - 1].cloneNode(true), track.children[0]);

    var cur = 1;              /* 0 = 尾部克隆 | 1..total = 真实张 | total+1 = 头部克隆 */
    var timer = null;
    var jumping = false;

    dotsBox.innerHTML = '';
    var dots = [];
    for (var i = 0; i < total; i++) {
      var d = document.createElement('button');
      d.type = 'button';
      d.className = 'banner-dot' + (i === 0 ? ' active' : '');
      (function (n) { d.onclick = function () { if (!jumping) { go(n + 1); restart(); } }; })(i);
      dotsBox.appendChild(d);
      dots.push(d);
    }

    function paint() {
      track.style.transform = 'translateX(-' + (cur * 100) + '%)';
      var active = ((cur - 1) % total + total) % total;
      dots.forEach(function (d, i) {
        d.className = 'banner-dot' + (i === active ? ' active' : '');
      });
    }

    /* 无动画瞬跳（从克隆张跳回对应的真实张） */
    function jump(pos) {
      track.style.transition = 'none';
      track.style.transform = 'translateX(-' + (pos * 100) + '%)';
      void track.offsetWidth;            /* 强制回流，让瞬跳立即生效 */
      track.style.transition = '';
    }

    function go(pos) {
      cur = pos;
      paint();
      /* 滑到克隆张后，等动画结束（CSS 0.5s）再瞬跳回真实张 */
      if (cur === total + 1 || cur === 0) {
        jumping = true;
        setTimeout(function () {
          var back = cur === total + 1 ? 1 : total;
          cur = back;            /* 关键：游标随瞬跳一起复位，否则下一页冲出轨道外（整屏空白） */
          jump(back);
          jumping = false;
        }, 520);
      }
    }

    function stop() { if (timer) { clearInterval(timer); timer = null; } }
    function restart() { stop(); timer = setInterval(function () { if (!jumping) go(cur + 1); }, 5000); }

    document.getElementById('bannerPrev').onclick = function () { if (!jumping) { go(cur - 1); restart(); } };
    document.getElementById('bannerNext').onclick = function () { if (!jumping) { go(cur + 1); restart(); } };

    banner.onmouseover = stop;
    banner.onmouseout = restart;

    jump(1);   /* 初始定位到真实第 1 张 */
    restart();
  }

  /* ---------- ⑦ 搜索 ---------- */
  function bindSearch() {
    var input = document.getElementById('searchInput');
    function doSearch() {
      state.keyword = input.value.trim();
      renderPaths(); renderExams(); renderPosts();
    }
    document.getElementById('searchBtn').onclick = doSearch;
    input.onkeydown = function (e) { if (e.key === 'Enter') doSearch(); };
  }

  function renderAll() {
    renderQuick(); renderPaths(); renderExams(); renderPosts();
  }

  /* ---------- 启动：先画空态 + 轮播，再一次 API 拿全首页数据 ---------- */
  renderAll();
  renderAnnounce();
  initBanner();
  bindSearch();
  Array.prototype.forEach.call(document.querySelectorAll('.sheet-close'), function (el) {
    el.onclick = function () {
      document.getElementById(el.getAttribute('data-close')).classList.remove('show');
    };
  });
  Array.prototype.forEach.call(document.querySelectorAll('.sheet-modal'), function (el) {
    el.addEventListener('click', function (ev) {
      if (ev.target === el) el.classList.remove('show');
    });
  });
  Auth.mountNavbar();

  api.site.home().then(function (res) {
    if (!res.ok) return;                     /* 失败时保持「暂无」占位 */
    state.announce = res.data.announce;
    state.quick = res.data.quick;
    state.categories = res.data.categories;
    state.paths = res.data.paths;
    state.exams = res.data.exams;
    state.posts = res.data.posts;
    state.boards = res.data.boards && res.data.boards.length ? res.data.boards : state.boards;
    renderAll();
    renderAnnounce();
  });
})();
