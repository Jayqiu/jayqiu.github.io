/* JayQiu Portfolio — Shared interactions */
(function () {
  'use strict';

  /* ----- 1. Theme toggle (dark / light) ----- */
  var root = document.documentElement;
  var THEME_KEY = 'jq-theme';
  var stored = localStorage.getItem(THEME_KEY);
  var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  var initial = stored || (prefersDark ? 'dark' : 'light');
  root.setAttribute('data-theme', initial);

  function setTheme(t) {
    root.setAttribute('data-theme', t);
    localStorage.setItem(THEME_KEY, t);
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-theme-toggle]');
    if (!btn) return;
    var current = root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    setTheme(current === 'dark' ? 'light' : 'dark');
  });

  /* ----- 2. Mobile nav toggle ----- */
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-nav-toggle]');
    if (t) {
      var links = document.querySelector('[data-nav-links]');
      if (links) links.classList.toggle('open');
      return;
    }
    var link = e.target.closest('[data-nav-links] a');
    if (link) {
      var l = document.querySelector('[data-nav-links]');
      if (l && l.classList.contains('open')) l.classList.remove('open');
    }
  });

  /* ----- 3. Mark active nav link ----- */
  function markActive() {
    var path = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
    document.querySelectorAll('[data-nav-links] a').forEach(function (a) {
      var href = (a.getAttribute('href') || '').toLowerCase();
      if (href && href === path) a.classList.add('active');
    });
  }
  markActive();

  /* ----- 4. Reveal-on-scroll animations ----- */
  if ('IntersectionObserver' in window) {
    // threshold 必须为 0：超高容器（如博客列表网格）的任意百分比阈值
    // 都可能落在首屏之外，导致页面加载后内容一直隐藏，直到滚动。
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0, rootMargin: '0px 0px -40px 0px' });

    document.querySelectorAll('.reveal').forEach(function (el) { io.observe(el); });
  } else {
    document.querySelectorAll('.reveal').forEach(function (el) {
      el.classList.add('is-visible');
    });
  }

  /* ----- 5. Animate progress bars when in view ----- */
  if ('IntersectionObserver' in window) {
    var pIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          var bar = e.target;
          var v = bar.getAttribute('data-value') || '0';
          bar.style.width = v + '%';
          pIO.unobserve(bar);
        }
      });
    }, { threshold: 0.5 });
    document.querySelectorAll('.progress-bar').forEach(function (b) {
      b.style.width = '0%';
      pIO.observe(b);
    });
  }

  /* ----- 6. Copy to clipboard ----- */
  function showToast(msg) {
    var t = document.getElementById('jq-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'jq-toast';
      t.className = 'toast';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.classList.remove('show'); }, 1800);
  }

  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-copy]');
    if (!btn) return;
    var value = btn.getAttribute('data-copy') || '';
    if (!value) return;
    var ok = function () {
      var orig = btn.innerHTML;
      btn.classList.add('copied');
      btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg><span>Copied</span>';
      showToast('Copied: ' + value);
      setTimeout(function () {
        btn.classList.remove('copied');
        btn.innerHTML = orig;
      }, 1600);
    };
    var fail = function () { showToast('Copy failed'); };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(value).then(ok, fail);
    } else {
      var ta = document.createElement('textarea');
      ta.value = value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); ok(); } catch (err) { fail(); }
      document.body.removeChild(ta);
    }
  });

  /* ----- 7. Current year in footer ----- */
  document.querySelectorAll('[data-year]').forEach(function (el) {
    el.textContent = new Date().getFullYear();
  });

  /* ----- 8. Project filter (work page) ----- */
  document.addEventListener('click', function (e) {
    var f = e.target.closest('[data-filter]');
    if (!f) return;
    var group = f.closest('[data-filter-group]');
    if (!group) return;
    group.querySelectorAll('[data-filter]').forEach(function (b) { b.classList.remove('active'); });
    f.classList.add('active');
    var tag = f.getAttribute('data-filter');
    document.querySelectorAll('[data-filter-target] [data-tags]').forEach(function (card) {
      var tags = card.getAttribute('data-tags') || '';
      var show = tag === 'all' || tags.split(/\s+/).indexOf(tag) !== -1;
      card.style.display = show ? '' : 'none';
    });
  });

  /* ----- 9. Reading progress bar (article pages) ----- */
  var pb = document.getElementById('reading-progress');
  if (pb) {
    var update = function () {
      var h = document.documentElement;
      var top = h.scrollTop || document.body.scrollTop;
      var height = h.scrollHeight - h.clientHeight;
      var pct = height > 0 ? (top / height) * 100 : 0;
      pb.style.width = pct + '%';
    };
    window.addEventListener('scroll', update, { passive: true });
    update();
  }
})();
