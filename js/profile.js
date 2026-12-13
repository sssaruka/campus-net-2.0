/* ============================================================
   个人中心：资料编辑 + 我的上传 + 我的帖子（审核状态）
   ============================================================ */
(function () {
  'use strict';

  var state = { user: null, exams: [], posts: [] };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function renderProfile() {
    var u = state.user;
    if (!u) return;
    document.getElementById('profileName').textContent = u.nickname;
    document.getElementById('profileSub').textContent =
      (u.school ? u.school.name + ' · ' : '') +
      (u.role === 'super' ? '平台超管' : u.role === 'admin' ? '管理员' : '学生');
    document.getElementById('pfNickname').value = u.nickname || '';
    document.getElementById('pfName').value = u.name || '';
    document.getElementById('pfSid').value = u.sid || '';
    document.getElementById('pfCollege').value = u.college || '';
    document.getElementById('pfDegree').value = u.degree || '';
    document.getElementById('pfYear').value = u.year || '';
    document.getElementById('pfEmail').value = u.email || '';
    document.getElementById('pfSchool').value = u.school ? u.school.name : '';
  }

  function renderExams() {
    var box = document.getElementById('myExams');
    if (!state.exams.length) {
      box.innerHTML = '<div class="list-state">还没有上传过真题</div>';
      return;
    }
    box.innerHTML = state.exams.map(function (e) {
      var status = e.status === 'pending' ? '待审核' :
        e.status === 'approved' ? '已通过' : '未通过';
      var note = e.status === 'approved' && !e.visible ? ' · 暂未展示' : '';
      var cls = e.status === 'approved' ? 'ok' : e.status === 'pending' ? 'pending' : 'bad';
      var kind = e.file && e.file.kind === 'image' ? '图片可下载' : '仅登记';
      var link = e.status === 'approved' && e.visible
        ? '<a class="profile-link" href="exams.html">去查看</a>' : '';
      return '<article class="profile-item">' +
        '<div class="profile-item-main">' +
          '<div class="profile-item-title">' + esc(e.title) + '</div>' +
          '<div class="profile-item-sub">' + esc(e.course) + ' · ' + esc(e.term) +
            ' · ' + esc(e.date) + '</div>' +
        '</div>' +
        '<div class="profile-item-side">' +
          '<span class="tag">' + esc(kind) + '</span>' +
          '<span class="status-badge ' + cls + '">' + status + note + '</span>' +
          link +
        '</div></article>';
    }).join('');
  }

  function renderPosts() {
    var box = document.getElementById('myPosts');
    if (!state.posts.length) {
      box.innerHTML = '<div class="list-state">还没有发过帖子</div>';
      return;
    }
    box.innerHTML = state.posts.map(function (p) {
      var status = p.status === 'pending' ? '待审核' :
        p.status === 'approved' ? '已发布' : '已下架';
      var cls = p.status === 'approved' ? 'ok' : p.status === 'pending' ? 'pending' : 'bad';
      var link = p.status === 'approved'
        ? '<a class="profile-link" href="post.html?id=' +
          encodeURIComponent(p.id) + '">去查看</a>' : '';
      return '<article class="profile-item">' +
        '<div class="profile-item-main">' +
          '<div class="profile-item-title">' + esc(p.title) + '</div>' +
          '<div class="profile-item-sub">' + esc(p.board) + ' · ' +
            new Date(p.createdAt).toLocaleDateString('zh-CN') + '</div>' +
        '</div>' +
        '<div class="profile-item-side">' +
          '<span class="status-badge ' + cls + '">' + status + '</span>' + link +
        '</div></article>';
    }).join('');
  }

  function render() { renderProfile(); renderExams(); renderPosts(); }

  function load() {
    Promise.all([api.auth.profile(), api.exams.mine(), api.posts.mine()])
      .then(function (rs) {
        if (!rs[0].ok) {
          var fail = document.getElementById('pfFail');
          fail.textContent = rs[0].message;
          fail.classList.add('show');
          return;
        }
        state.user = rs[0].data;
        state.exams = rs[1].ok ? rs[1].data : [];
        state.posts = rs[2].ok ? rs[2].data : [];
        render();
      });
  }

  document.getElementById('profileForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var ok = document.getElementById('pfSuccess');
    var fail = document.getElementById('pfFail');
    ok.classList.remove('show');
    fail.classList.remove('show');
    var d = {
      nickname: document.getElementById('pfNickname').value.trim(),
      name: document.getElementById('pfName').value.trim(),
      sid: document.getElementById('pfSid').value.trim(),
      college: document.getElementById('pfCollege').value.trim(),
      degree: document.getElementById('pfDegree').value,
      year: document.getElementById('pfYear').value.trim()
    };
    if (d.nickname.length < 2 || d.nickname.length > 16) {
      fail.textContent = '昵称需要 2～16 个字符';
      fail.classList.add('show');
      return;
    }
    if (d.year && !/^\d{4}$/.test(d.year)) {
      fail.textContent = '入学年份需为 4 位数字';
      fail.classList.add('show');
      return;
    }
    api.auth.updateProfile(d).then(function (res) {
      if (!res.ok) {
        fail.textContent = res.message;
        fail.classList.add('show');
        return;
      }
      state.user = res.data;
      renderProfile();
      ok.textContent = '✅ 资料已保存';
      ok.classList.add('show');
      api.auth.me().then(function () { Auth.mountNavbar(); });
    });
  });

  Array.prototype.forEach.call(document.querySelectorAll('[data-ptab]'), function (btn) {
    btn.onclick = function () {
      var name = btn.getAttribute('data-ptab');
      Array.prototype.forEach.call(document.querySelectorAll('[data-ptab]'), function (b) {
        b.classList.toggle('active', b === btn);
      });
      ['info', 'exams', 'posts'].forEach(function (k) {
        document.getElementById('panel-' + k).classList.toggle('auth-hidden', k !== name);
      });
    };
  });

  Auth.mountNavbar().then(function () {
    if (!Auth.current()) {
      location.href = Auth.loginUrl('profile.html');
      return;
    }
    load();
  });
})();
