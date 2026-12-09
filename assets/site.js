/* 반짝이네 삼촌 — 공통 스크립트 (redesign)
 * 콘텐츠 렌더링, 견적 질문지, Supabase 저장, 유입 추적, 모션을 담당합니다.
 * 공개용(publishable) 키만 사용합니다. 고객 정보 조회는 RLS로 관리자만 가능합니다.
 */
(() => {
'use strict';
const CONFIG = {
  supabaseUrl: 'https://wqojzrpsfjkecfybmuax.supabase.co',
  supabaseKey: 'sb_publishable_VmJzx86G5PeNmazwCRXWgQ_Wdgaz5EC',
  consentVersion: '2026-11-20-v2'
};
const DEFAULTS = window.SITE_CONTENT || {};
let C = DEFAULTS;
let quoteApi = null;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const safeUrl = u => (/^https:\/\//.test(u || '') ? u : '');

/* ── 유입 추적 (30일 보관, 광고 클릭 시 갱신) ── */
const TRACK_KEYS = ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','gclid','n_media','n_query','n_rank','n_ad_group','n_ad','n_keyword_id','n_keyword','n_campaign_type','n_ad_group_type','NaPm'];
const store = (() => { try { return window.localStorage; } catch (e) { return null; } })();
const currentAd = () => { const q = new URLSearchParams(location.search), o = {}; TRACK_KEYS.forEach(k => { const v = q.get(k); if (v) o[k] = v.slice(0, 200); }); return o; };
const touch = (() => {
  let t = null; try { t = JSON.parse((store && store.getItem('banjjak_touch_v1')) || 'null'); } catch (e) {}
  if (t && (!t.first_visit_at || Date.now() - Date.parse(t.first_visit_at) > 30 * 864e5)) t = null;
  const ad = currentAd();
  let ref = ''; try { if (document.referrer) { const r = new URL(document.referrer); if (r.host !== location.host) ref = (r.origin + r.pathname).slice(0, 200); } } catch (e) {}
  if (!t || Object.keys(ad).length) {
    t = { params: Object.keys(ad).length ? ad : ((t && t.params) || {}), landing_page: location.pathname, first_visit_at: new Date().toISOString(), referrer: ref || ((t && t.referrer) || '') };
    try { store && store.setItem('banjjak_touch_v1', JSON.stringify(t)); } catch (e) {}
  }
  return t;
})();
const IS_PREVIEW = new URLSearchParams(location.search).get('preview') === '1';
function track(name, params) {
  if (IS_PREVIEW) return;
  const p = Object.assign({ page_category: document.body.dataset.page || '' }, params || {});
  const T = (typeof C !== 'undefined' && C && C.tracking) || {};
  const contact = name === 'kakao_click' || name === 'phone_click';
  try { if (typeof gtag === 'function') gtag('event', name, p); } catch (e) {}
  try { if (typeof gtag === 'function' && T.googleAds) { const lbl = name === 'generate_lead' ? T.googleAdsLeadLabel : contact ? T.googleAdsContactLabel : ''; if (lbl) gtag('event', 'conversion', { send_to: T.googleAds + '/' + lbl }); } } catch (e) {}
  try { if (typeof fbq === 'function') { if (name === 'generate_lead') fbq('track', 'Lead', { content_category: p.service_type || '' }); else if (contact) fbq('track', 'Contact'); } } catch (e) {}
  try { if (name === 'generate_lead' && window.wcs && typeof wcs.cnv === 'function' && typeof wcs_do === 'function') { const n = {}; n.cnv = wcs.cnv('4', '1'); wcs_do(n); } } catch (e) {}
}
/* 광고 추적 코드 불러오기 (ID가 입력된 것만) */
function setupTracking() {
  if (IS_PREVIEW) return;
  const T = C.tracking || {};
  const ok = { ga4: /^G-[A-Z0-9]{4,20}$/, googleAds: /^AW-[0-9]{6,15}$/, metaPixel: /^[0-9]{10,20}$/, naverWa: /^s_[0-9a-zA-Z]{6,30}$/ };
  const v = k => (ok[k].test(String(T[k] || '').trim()) ? String(T[k]).trim() : '');
  const ga4 = v('ga4'), aw = v('googleAds'), px = v('metaPixel'), nv = v('naverWa');
  const load = src => { const sc = document.createElement('script'); sc.async = true; sc.src = src; document.head.append(sc); return sc; };
  if (ga4 || aw) {
    window.dataLayer = window.dataLayer || []; window.gtag = function () { dataLayer.push(arguments); };
    gtag('js', new Date()); if (ga4) gtag('config', ga4); if (aw) gtag('config', aw);
    load('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(ga4 || aw));
  }
  if (px) {
    const f = window.fbq = function () { f.callMethod ? f.callMethod.apply(f, arguments) : f.queue.push(arguments); };
    if (!window._fbq) window._fbq = f; f.push = f; f.loaded = true; f.version = '2.0'; f.queue = [];
    fbq('init', px); fbq('track', 'PageView');
    load('https://connect.facebook.net/en_US/fbevents.js');
  }
  if (nv) {
    window.wcs_add = window.wcs_add || {}; window.wcs_add.wa = nv;
    load('https://wcs.naver.net/wcslog.js').onload = () => { try { if (window.wcs) { wcs.inflow(location.hostname); wcs_do({}); } } catch (e) {} };
  }
}

/* ── 콘텐츠 바인딩 ── */
function photo(src, label, tag, path) {
  const s = safeUrl(src) || (/^(assets|images)\//.test(src || '') ? src : '');
  return `<div class="photo"${path ? ` data-path="${esc(path)}"` : ''}>${s ? `<img src="${esc(s)}" alt="${esc(label)}" loading="lazy">` : `<div class="ph">${esc(label)}<br>실제 사진 등록 예정</div>`}${tag ? `<span class="tag">${esc(tag)}</span>` : ''}</div>`;
}
function bindText() {
  $$('[data-c]').forEach(el => {
    const v = get(C, el.dataset.c); if (v == null) return;
    if (el.tagName !== 'P') { el.textContent = v; return; }
    // 문장 단위로 나눠서, 휴대폰에서는 문장마다 줄을 바꿉니다(관리자에서 넣은 줄바꿈도 유지).
    el.replaceChildren(...String(v).split('\n').flatMap((line, i) => {
      const parts = (line.match(/[^.!?]+[.!?]+["'”’)]*\s*|[^.!?]+$/g) || [line]).map(t => { const sp = document.createElement('span'); sp.className = 'sent'; sp.textContent = t.trim() + ' '; return sp; });
      return i ? [document.createElement('br'), ...parts] : parts;
    }));
  });
  $$('[data-photo]').forEach(el => { el.outerHTML = photo(get(C, el.dataset.photo), el.dataset.label || '대표 작업 사진', '', el.dataset.photo); });
}
function bindSite() {
  const s = C.site || {};
  $$('[data-blog]').forEach(a => { const u = safeUrl(s.blogUrl); if (u) { a.href = u; a.target = '_blank'; a.rel = 'noopener'; } else a.remove(); });
  $$('[data-kakao]').forEach(b => b.addEventListener('click', e => {
    e.preventDefault(); const u = safeUrl(s.kakaoUrl);
    if (!/^https:\/\/open\.kakao\.com\//.test(u)) { alert('카카오톡 상담 링크를 준비 중입니다. 견적 신청을 이용해 주세요.'); return; }
    track('kakao_click'); window.open(u, '_blank', 'noopener,noreferrer');
  }));
  const tel = String(s.phone || '').replace(/[^0-9+]/g, '');
  $$('[data-tel]').forEach(a => { if (tel.length >= 8) { a.href = 'tel:' + tel; a.hidden = false; const t = a.querySelector('[data-tel-text]'); if (t) t.textContent = s.phone; a.addEventListener('click', () => track('phone_click')); } else a.hidden = true; });
  const bizv = Object.assign({}, s.business || {}, { phone: s.phone || '', brand: s.brand || '' });
  $$('[data-biz]').forEach(el => { const v = String(bizv[el.dataset.biz] || '').trim(); el.textContent = v || '(등록 예정)'; });
  $$('[data-copy]').forEach(el => { el.textContent = `© ${new Date().getFullYear()} ${(s.business && s.business.name) || s.brand || ''}. All rights reserved.`; });
  const b = C.banner || {}; const bn = $('#banner');
  if (bn && b.enabled && b.text) { bn.hidden = false; const u = safeUrl(b.link); bn.innerHTML = u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(b.text)}</a>` : esc(b.text); }
  const biz = s.business || {}; const fb = $('#bizinfo');
  if (fb) {
    const item = (k, v, html) => v ? `<span class="bi">${k ? `<span class="bk">${esc(k)} :</span> ` : ''}${html || esc(v)}</span>` : '';
    const tel = s.phone ? `<a href="tel:${esc(String(s.phone).replace(/[^0-9+]/g, ''))}">${esc(s.phone)}</a>` : '';
    const mail = biz.email ? `<a href="mailto:${esc(biz.email)}">${esc(biz.email)}</a>` : '';
    const line1 = [item('', biz.name), item('대표자', biz.owner), item('', biz.address), item('사업자등록번호', biz.regNo), item('통신판매업 신고', biz.mailOrderNo)].filter(Boolean);
    const line2 = [item('연락처', s.phone, tel), item('이메일', biz.email, mail), item('개인정보 보호책임자', biz.privacyOfficer), item('서비스 지역', s.region)].filter(Boolean);
    const sep = '<span class="bs" aria-hidden="true">|</span>';
    fb.innerHTML = (line1.length || line2.length) ? [line1, line2].filter(l => l.length).map(l => `<p>${l.join(sep)}</p>`).join('') : '<p>사업자 정보 등록 예정</p>';
  }
}
const STAT_ICONS = {
  bucket: '<svg viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="sb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2faf1"/><stop offset="1" stop-color="#c9e6c6"/></linearGradient><linearGradient id="sg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4cc544"/><stop offset="1" stop-color="#176B35"/></linearGradient></defs><ellipse cx="60" cy="104" rx="38" ry="6" fill="#0e2f1c" opacity=".08"/><path d="M34 50h52l-6 46a8 8 0 0 1-8 7H48a8 8 0 0 1-8-7z" fill="url(#sb)" stroke="#7fbf7b" stroke-width="2.5"/><path d="M38 62h44" stroke="#7fbf7b" stroke-width="2" opacity=".6"/><path d="M36 50c0-18 48-18 48 0" fill="none" stroke="url(#sg)" stroke-width="5" stroke-linecap="round"/><circle cx="46" cy="47" r="9" fill="#fff" stroke="#b9d8b6" stroke-width="2"/><circle cx="58" cy="42" r="11" fill="#fff" stroke="#b9d8b6" stroke-width="2"/><circle cx="72" cy="46" r="9" fill="#fff" stroke="#b9d8b6" stroke-width="2"/><rect x="54" y="76" width="40" height="12" rx="4" fill="url(#sg)"/><path d="M58 88v8M64 88v8M70 88v8M76 88v8M82 88v8M88 88v8" stroke="#cfe0cf" stroke-width="3" stroke-linecap="round"/><path d="M96 22l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#35AF2F"/><path d="M22 34l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#35AF2F" opacity=".7"/></svg>',
  building: '<svg viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="bg2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4cc544"/><stop offset="1" stop-color="#176B35"/></linearGradient></defs><ellipse cx="60" cy="104" rx="38" ry="6" fill="#0e2f1c" opacity=".08"/><rect x="30" y="30" width="40" height="72" rx="6" fill="#fff" stroke="#d3ddd3"/><rect x="66" y="52" width="26" height="50" rx="5" fill="url(#bg2)"/><g fill="#cfe0cf"><rect x="38" y="40" width="9" height="9" rx="2"/><rect x="53" y="40" width="9" height="9" rx="2"/><rect x="38" y="56" width="9" height="9" rx="2"/><rect x="53" y="56" width="9" height="9" rx="2"/><rect x="38" y="72" width="9" height="9" rx="2"/><rect x="53" y="72" width="9" height="9" rx="2"/></g><path d="M98 20l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#35AF2F"/></svg>',
  heart: '<svg viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="hg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4cc544"/><stop offset="1" stop-color="#176B35"/></linearGradient></defs><ellipse cx="60" cy="104" rx="34" ry="6" fill="#0e2f1c" opacity=".08"/><path d="M60 94S26 72 26 48a17 17 0 0 1 34-6 17 17 0 0 1 34 6c0 24-34 46-34 46z" fill="url(#hg)"/><path d="M44 46a8 8 0 0 1 8-8" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none" opacity=".7"/><path d="M98 22l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="#35AF2F"/></svg>'
};
const R = {
  services(el, list) { el.innerHTML = list.map(x => `<a class="choice" href="${esc(x.href)}" data-rv>${photo(x.image, x.title + ' 대표 사진')}<div class="body"><div class="no">${esc(x.no)} — ${esc(x.en)}</div><h2>${esc(x.title)}</h2><p>${esc(x.desc)}</p></div><span class="go" aria-hidden="true">↗</span></a>`).join(''); },
  details(el, list) { el.innerHTML = list.map(x => `<figure class="detail" data-rv>${photo(x.image, x.title + ' 작업 사진')}<figcaption><b>${esc(x.title)}</b><span>${esc(x.desc)}</span></figcaption></figure>`).join(''); },
  concerns(el, list) { el.innerHTML = list.map((x, i) => `<div class="concern" data-rv><div class="n">0${i + 1}</div><h3>${esc(x.title)}</h3><p>${esc(x.desc)}</p></div>`).join(''); },
  types(el, list) {
    el.innerHTML = `<div class="tabs" role="tablist">${list.map((x, i) => `<button class="tab" role="tab" aria-selected="${i === 0}" data-i="${i}">${esc(x.title)}</button>`).join('')}</div><div class="tabpanel" role="tabpanel"></div>`;
    const panel = $('.tabpanel', el);
    const show = i => { const x = list[i]; panel.classList.remove('fade-swap'); void panel.offsetWidth; panel.classList.add('fade-swap');
      panel.innerHTML = `<div><h3>${esc(x.title)}</h3><p>${esc(x.desc)}</p><button class="btn" data-quote data-preset="${esc(x.title)}">이 서비스로 견적 받기 <span class="arr">↗</span></button></div>${photo(x.image, x.title + ' 작업 사진')}`; };
    $$('.tab', el).forEach(t => t.addEventListener('click', () => { $$('.tab', el).forEach(o => o.setAttribute('aria-selected', String(o === t))); show(+t.dataset.i); }));
    show(0);
  },
  scope(el, list) { el.innerHTML = list.map(x => `<div class="scope-card" data-rv><h3>${esc(x.area)}<span>${x.items.length}개 항목</span></h3><ul>${x.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join(''); },
  gallery(el, list) { el.innerHTML = list.map(x => `<figure style="margin:0" data-rv><div class="ba">${photo(x.before, x.title + ' 작업 전', 'BEFORE')}${photo(x.after, x.title + ' 작업 후', 'AFTER')}</div><figcaption class="ba-cap">${esc(x.title)}<span>${esc(x.desc || (x.before && x.after ? '실제 작업' : '사진 등록 예정'))}</span></figcaption></figure>`).join(''); },
  process(el, list) { el.innerHTML = list.map(x => `<div class="step" data-rv><i></i><h3>${esc(x.title)}</h3><p>${esc(x.desc)}</p></div>`).join(''); },
  extra(el, x) { el.innerHTML = `<div class="extra-box" data-rv><h3>${esc(x.addedTitle || '추가 요금이 생길 수 있는 경우')}</h3><ul>${x.added.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div><div class="extra-box" data-rv><h3>${esc(x.excludedTitle || '기본 작업에서 제외되는 범위')}</h3><ul>${x.excluded.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`; },
  meta(el, list) { el.innerHTML = list.map(x => `<div><b>${esc(x.k)}</b>${esc(x.v)}</div>`).join(''); },
  promises(el, list) { el.innerHTML = list.map((x, i) => `<div class="pr" data-rv><span>0${i + 1}</span><b>${esc(x.title)}</b><small>${esc(x.desc)}</small></div>`).join(''); },
  audience(el, list) { el.innerHTML = list.map(x => `<article class="aud" data-rv><span class="aud-tag">${esc(x.tag)}</span><p class="aud-q">“${esc(x.quote)}”</p><ul>${(x.points || []).map(i => `<li>${esc(i)}</li>`).join('')}</ul><button class="btn line" data-quote data-preset="${esc(x.service || x.tag)}">이 공간 견적 받기 <span class="arr">↗</span></button></article>`).join(''); },
  principles(el, list) { el.innerHTML = list.map((x, i) => `<li data-rv><span class="pn">${i + 1}</span><div><h3>${esc(x.title)}</h3><p>${esc(x.desc)}</p></div></li>`).join(''); },
  cases(el, list) {
    const cats = [...new Set(list.map(x => x.category).filter(Boolean))];
    el.innerHTML = `${cats.length > 1 ? `<div class="chips" role="tablist"><button class="chip" aria-selected="true" data-cat="">전체</button>${cats.map(c => `<button class="chip" aria-selected="false" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}<div class="case-grid">${list.map(x => `<figure class="case" data-cat="${esc(x.category || '')}" data-rv><div class="ba">${photo(x.before, x.title + ' 작업 전', 'BEFORE')}${photo(x.after, x.title + ' 작업 후', 'AFTER')}</div><figcaption class="ba-cap">${esc(x.title)}<span>${esc(x.desc || (x.before && x.after ? '실제 작업' : '사진 등록 예정'))}</span></figcaption></figure>`).join('')}</div>`;
    $$('.chip', el).forEach(b => b.addEventListener('click', () => { $$('.chip', el).forEach(o => o.setAttribute('aria-selected', String(o === b))); $$('.case', el).forEach(f => { f.hidden = !!b.dataset.cat && f.dataset.cat !== b.dataset.cat; }); }));
  },
  services(el, list) { el.innerHTML = list.map(x => `<article class="svc" data-rv>${photo(x.image, x.title + ' 사진')}<div class="svc-b"><h3>${esc(x.title)}</h3><p>${esc(x.desc)}</p><div class="tags">${(x.tags || []).map(t => `<span>#${esc(t)}</span>`).join('')}</div>${/^[a-z]+\.html$/.test(x.link || '') ? `<a class="more" href="${esc(x.link)}">자세히 보기 →</a>` : `<a class="more" href="#" data-quote>견적 문의 →</a>`}</div></article>`).join(''); },
  lptrust(el, list) { el.innerHTML = list.map(x => `<div data-rv><b>${esc(x.title)}</b><small>${esc(x.desc)}</small></div>`).join(''); },
  stats(el, list) {
    const items = (list || []).filter(x => /^[0-9][0-9,.]*$/.test(String(x.value || '').trim()));
    const sec = el.closest('[data-stats-sec]') || el;
    if (!items.length) { sec.hidden = true; return; }
    sec.hidden = false;
    el.innerHTML = items.map(x => { const n = Number(String(x.value).replace(/,/g, '')); return `<div class="stat" data-rv>${STAT_ICONS[x.icon] || STAT_ICONS.bucket}<div class="num"><span data-to="${n}">${n.toLocaleString('ko-KR')}</span><small>${esc(x.suffix || '')}</small></div><div class="lab">${esc(x.label || '')}</div></div>`; }).join('');
    const nums = $$('[data-to]', el);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
    nums.forEach(sp => { sp.textContent = '0'; });
    const io = new IntersectionObserver(es => es.forEach(e => { if (!e.isIntersecting) return; io.unobserve(e.target); const sp = e.target, to = Number(sp.dataset.to), t0 = performance.now(), D = 1600;
      const step = t => { const k = Math.min(1, (t - t0) / D), v = Math.round(to * (1 - Math.pow(1 - k, 3))); sp.textContent = v.toLocaleString('ko-KR'); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); }), { threshold: .4 });
    nums.forEach(sp => io.observe(sp));
  },
  faq(el, list) { el.innerHTML = list.map(x => `<details data-rv><summary>${esc(x.q)}<i aria-hidden="true"></i></summary><div class="a">${esc(x.a)}</div></details>`).join(''); }
};
function bindLists() { $$('[data-r]').forEach(el => { const [fn, path] = el.dataset.r.split(':'); const v = get(C, path); if (v && R[fn]) R[fn](el, v); }); }

/* ── 견적 질문지 ── */
function Quote(cfg) {
  const sheet = $('#quote'); if (!sheet || !cfg) return null;
  const form = $('#qform', sheet), body = $('#qsteps', sheet), bar = $('#qbarFill', sheet), cnt = $('#qcount', sheet);
  const prev = $('#qprev', sheet), next = $('#qnext', sheet), err = $('#qerr', sheet), main = $('#qmain', sheet), done = $('#qdone', sheet);
  const steps = (cfg.steps || []).filter(s => !s.hidden); let cur = 0, submitting = false, requestId = null, lastFocus = null;
  const today = (() => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); })();
  const optHtml = (s, type) => `<div class="opts${s.columns ? ' c' + s.columns : ''}">${s.options.map((o, i) => `<label class="opt"><input type="${type}" name="q_${esc(s.id)}" value="${i}"><span><b>${esc(o.label)}</b>${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</span></label>`).join('')}</div>`;
  const srcOpts = (C.sources || ['홈페이지']).map(s => `<option>${esc(s)}</option>`).join('');
  body.innerHTML = steps.map((s, i) => {
    let inner = '';
    if (s.type === 'single') inner = optHtml(s, 'radio');
    else if (s.type === 'multi') inner = optHtml(s, 'checkbox');
    else if (s.type === 'text') inner = `<label class="fld"><span class="sr">${esc(s.title)}</span><input name="${esc(s.field)}" maxlength="${s.maxlength || 100}" placeholder="${esc(s.placeholder || '')}" autocomplete="off"></label>${s.optional ? '<p class="hint" style="margin-top:-4px">모르시면 비워두셔도 돼요.</p>' : ''}`;
    else if (s.type === 'schedule') inner = `<label class="fld">희망 날짜<input name="date" type="date" min="${today}"></label><div class="sublabel">희망 시간대</div>${optHtml(Object.assign({ columns: 3 }, s), 'radio')}<label class="fld" style="margin-top:16px">다른 후보 날짜 (선택)<input name="alt_dates" maxlength="100" placeholder="예: 12월 13일, 12월 셋째 주"></label>`;
    else if (s.type === 'notes') inner = `<label class="fld">요청 사항 (선택)<textarea name="details" rows="4" maxlength="800" placeholder="예: 오후 3시 이후 이삿짐이 들어와요."></textarea></label><label class="fld">반짝이네 삼촌을 어떻게 알게 되셨나요?<select name="source">${srcOpts}</select></label>`;
    else if (s.type === 'contact') inner = `<div class="summary" id="qsummary"></div><label class="fld">성함<input name="name" maxlength="60" autocomplete="name" placeholder="성함"></label><label class="fld">연락처<input name="phone" type="tel" inputmode="tel" maxlength="30" autocomplete="tel" placeholder="010-0000-0000"></label>
      <div class="consent"><label><input type="checkbox" id="cPrivacy"><span><strong>[필수] 개인정보 수집·이용 동의</strong><small>수집: ${esc(cfg.consentCollect)}<br>목적: 견적 안내, 상담, 일정 조율 및 문의 이력 관리<br>보유: 상담 종료 후 1년(법령상 별도 보존 의무가 있는 경우 제외)<br>동의를 거부할 수 있으나, 이 경우 견적 신청이 불가합니다.</small></span></label>
      <label><input type="checkbox" id="cMarketing"><span><strong>[선택] 광고성 정보 수신 동의</strong><small>할인·이벤트·재이용 안내를 문자/전화로 받습니다. 동의하지 않아도 신청할 수 있으며 언제든 철회할 수 있습니다.</small></span></label>
      <span class="pv">동의 여부·문구 버전·일시가 함께 기록됩니다. <a href="privacy.html" target="_blank" rel="noopener">개인정보 처리방침</a></span></div>`;
    return `<section class="qstep" data-i="${i}" aria-labelledby="qt${i}"><span class="eyebrow">STEP ${String(i + 1).padStart(2, '0')}</span><h3 id="qt${i}">${esc(s.title)}</h3><p class="hint">${esc(s.hint || '')}</p>${inner}</section>`;
  }).join('');
  const secs = $$('.qstep', body);
  const val = n => { const el = form.elements[n]; return el ? String(el.value || '').trim() : ''; };
  const picked = s => $$(`[name="q_${s.id}"]:checked`, form).map(i => s.options[+i.value]);
  const digits = () => val('phone').replace(/[^0-9]/g, '');
  function valid(i) {
    const s = steps[i];
    switch (s.type) {
      case 'single': return picked(s).length === 1;
      case 'multi': return picked(s).length > 0;
      case 'text': return s.optional ? true : val(s.field).length >= (s.minlength || 1);
      case 'schedule': return !!val('date') && val('date') >= today && picked(s).length === 1;
      case 'contact': return val('name').length > 0 && /^0[0-9]{8,10}$/.test(digits()) && /^[0-9][0-9 ()-]{6,29}$/.test(val('phone')) && $('#cPrivacy', form).checked;
      default: return true;
    }
  }
  const refresh = () => { next.disabled = submitting || !valid(cur); };
  function summary() {
    const lines = [];
    steps.forEach(s => {
      if (s.type === 'single' || s.type === 'multi') { const p = picked(s).filter(o => !o.none).map(o => o.label); lines.push(`${(s.label || s.title)}: ${p.join(', ') || '없음'}`); }
      else if (s.type === 'text') lines.push(`${(s.label || s.title)}: ${val(s.field) || '없음'}`);
      else if (s.type === 'schedule') lines.push(`희망 일정: ${val('date')} ${picked(s).map(o => o.label).join('')}${val('alt_dates') ? ' / 후보: ' + val('alt_dates') : ''}`);
    });
    return lines.join('\n');
  }
  function show(i) {
    cur = i; secs.forEach((s, k) => s.classList.toggle('on', k === i));
    bar.style.width = Math.round((i + 1) / steps.length * 100) + '%'; cnt.textContent = `${i + 1} / ${steps.length}`;
    prev.style.visibility = i === 0 ? 'hidden' : 'visible'; next.textContent = i === steps.length - 1 ? '견적 신청하기' : '다음'; err.textContent = '';
    if (steps[i].type === 'contact') $('#qsummary', form).textContent = summary();
    $('.scroll', sheet).scrollTop = 0; refresh();
    if (matchMedia('(hover:hover)').matches) { const f = $('input:not([type=radio]):not([type=checkbox]),textarea', secs[i]); if (f) setTimeout(() => f.focus({ preventScroll: true }), 60); }
  }
  // "해당 없음"은 단독 선택
  steps.forEach(s => { if (s.type !== 'multi') return; const boxes = $$(`[name="q_${s.id}"]`, form);
    boxes.forEach(b => b.addEventListener('change', () => { if (!b.checked) return; const isNone = s.options[+b.value].none; boxes.forEach(o => { if (o !== b && (isNone || s.options[+o.value].none)) o.checked = false; }); })); });
  form.addEventListener('input', refresh);
  form.addEventListener('change', e => { refresh(); const s = steps[cur];
    if (e.target.type === 'radio' && s.type === 'single' && cur < steps.length - 1) setTimeout(() => { if (valid(cur)) show(cur + 1); }, 280); });
  form.addEventListener('submit', e => { e.preventDefault(); next.click(); });
  prev.addEventListener('click', () => cur > 0 && show(cur - 1));
  next.addEventListener('click', () => {
    if (!valid(cur)) { err.textContent = steps[cur].type === 'contact' ? '성함, 연락처(숫자), 필수 동의를 확인해 주세요.' : '항목을 선택하거나 입력해 주세요.'; return; }
    cur < steps.length - 1 ? show(cur + 1) : submit();
  });
  function details_of() {
    const o = {};
    steps.forEach(s => { if (!s.detailKey) return; let v = '';
      if (s.type === 'single' || s.type === 'multi') v = picked(s).filter(x => !x.none).map(x => x.label).join(', ');
      else if (s.type === 'text') v = val(s.field);
      if (v) o[s.detailKey] = v.slice(0, 200); });
    return o;
  }
  async function submit() {
    if (submitting) return;
    if (new URLSearchParams(location.search).get('preview') === '1') { err.textContent = '미리보기 화면에서는 견적이 접수되지 않습니다.'; return; }
    const svcStep = steps.find(s => s.id === 'service'); const svc = svcStep ? picked(svcStep)[0] : null;
    const memo = val('details');
    const details = ('[견적 질문지]\n' + summary() + (memo ? '\n\n[고객 요청 사항]\n' + memo : '')).slice(0, 1500);
    const attribution = Object.assign({}, touch.params || {}, currentAd(), { landing_category: cfg.category, landing_page: touch.landing_page || location.pathname, submit_page: location.pathname, first_visit_at: touch.first_visit_at || '' }, touch.referrer ? { referrer: touch.referrer } : {});
    if (!requestId) requestId = (crypto.randomUUID ? crypto.randomUUID() : ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)));
    const payload = { request_id: requestId, name: val('name'), phone: val('phone'), service: svc ? svc.service : '', requested_date: val('date'), area: val('address'), size: val('size'), source: val('source') || '홈페이지', details,
      privacy_agreed: true, marketing_agreed: $('#cMarketing', form).checked, consent_version: CONFIG.consentVersion, attribution, service_details: details_of() };
    submitting = true; refresh(); next.textContent = '보내는 중…'; err.textContent = '';
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const res = await fetch(CONFIG.supabaseUrl + '/rest/v1/rpc/submit_cleaning_inquiry', { method: 'POST', signal: ctrl.signal, headers: { apikey: CONFIG.supabaseKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_payload: payload }) });
      if (!res.ok) { const e = new Error('HTTP ' + res.status); e.status = res.status; throw e; }
      track('generate_lead', { service_type: payload.service }); requestId = null; main.hidden = true; done.hidden = false;
    } catch (e) {
      err.textContent = e.status === 429 ? '같은 연락처로 짧은 시간에 여러 번 신청되었습니다. 잠시 후 다시 시도하시거나 카카오톡으로 문의해 주세요.' : e.status === 400 ? '입력 내용을 저장하지 못했습니다. 연락처와 날짜를 다시 확인해 주세요.' : '일시적인 오류로 접수하지 못했습니다. 잠시 후 다시 시도하시거나 카카오톡으로 문의해 주세요.';
      console.error(e);
    } finally { clearTimeout(timer); submitting = false; if (!main.hidden) { next.textContent = '견적 신청하기'; refresh(); } }
  }
  $('#qrestart', sheet).addEventListener('click', () => { form.reset(); main.hidden = false; done.hidden = true; show(0); });
  function open(preset) {
    lastFocus = document.activeElement; sheet.classList.add('open'); sheet.setAttribute('aria-hidden', 'false'); document.body.style.overflow = 'hidden';
    if (preset && cur === 0 && main.hidden === false) { const s = steps[0]; const idx = s.options.findIndex(o => o.label === preset || o.service === preset);
      if (idx >= 0) { const r = $(`[name="q_${s.id}"][value="${idx}"]`, form); r.checked = true; show(1); return; } }
    show(cur); track('quote_open');
  }
  function close() { sheet.classList.remove('open'); sheet.setAttribute('aria-hidden', 'true'); document.body.style.overflow = ''; if (lastFocus) lastFocus.focus({ preventScroll: true }); }
  $$('[data-close]', sheet).forEach(b => b.addEventListener('click', close));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheet.classList.contains('open')) close(); });
  document.addEventListener('click', e => { const t = e.target.closest('[data-quote]'); if (t) { e.preventDefault(); open(t.dataset.preset); } });
  $$('[data-kakao-done]', sheet).forEach(b => b.addEventListener('click', () => $('[data-kakao]').click()));
  show(0);
  return { open, close, goto(id) { const i = steps.findIndex(s => s.id === id); if (i < 0) return false; main.hidden = false; done.hidden = true; open(); show(i); return true; } };
}

/* ── 모션 ── */
function motion() {
  const hd = $('.hd'); if (hd) { const f = () => hd.classList.toggle('scrolled', scrollY > 8); f(); addEventListener('scroll', f, { passive: true }); }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
  document.documentElement.classList.add('motion');
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .12, rootMargin: '0px 0px -40px 0px' });
  $$('[data-rv]').forEach((el, i) => { el.style.transitionDelay = (i % 4) * 70 + 'ms'; io.observe(el); });
}

/* ── 광고 랜딩페이지 전용: 검색 키워드 표시, 가격 표시, 떠오르는 신청 바 ── */
function landing() {
  const kwEl = $('[data-kw]');
  if (kwEl) {
    const q = new URLSearchParams(location.search);
    let kw = q.get('kw') || q.get('n_keyword') || q.get('utm_term') || '';
    kw = kw.replace(/[^0-9A-Za-z가-힣 ·]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
    const tpl = String(get(C, kwEl.dataset.kw) || '');
    if (kw && tpl.includes('{kw}')) { kwEl.textContent = tpl.replace('{kw}', kw); kwEl.hidden = false; } else kwEl.hidden = true;
  }
  $$('[data-price]').forEach(el => { const t = String(get(C, el.dataset.price) || '').trim(); const box = el.closest('[data-price-box]') || el; if (t) { el.textContent = t; box.hidden = false; } else box.hidden = true; });
  const bar = $('.lpbar'), hero = $('.lp-hero');
  if (bar && hero) { const f = () => bar.classList.toggle('show', hero.getBoundingClientRect().bottom < 0 || innerWidth <= 760); f(); addEventListener('scroll', f, { passive: true }); addEventListener('resize', f); }
}

/* ── 첫 화면 작업 사진 슬라이드 (2장 이상일 때 4초마다 교체) ── */
function heroSlides() {
  const page = document.body.dataset.page || ''; const box = $('.lp-hero .photo'); if (!box) return;
  const list = (get(C, page + '.hero.images') || []).map(x => x && typeof x === 'object' ? x.image : x)
    .map(u => safeUrl(u) || (/^(assets|images)\//.test(u || '') ? u : '')).filter(Boolean);
  if (list.length < 2) return;
  box.classList.add('slides');
  box.innerHTML = list.map((u, i) => `<img src="${esc(u)}" alt="작업 사진 ${i + 1}" ${i ? 'loading="lazy"' : ''} class="${i ? '' : 'on'}">`).join('')
    + `<div class="dots" aria-hidden="true">${list.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>`;
  const imgs = $$('img', box), dots = $$('.dots i', box); let cur = 0;
  const show = n => { [imgs[cur], dots[cur]].forEach(e => e.classList.toggle('on', false)); cur = n % imgs.length; [imgs[cur], dots[cur]].forEach(e => e.classList.toggle('on', true)); };
  setInterval(() => { if (!document.hidden) show(cur + 1); }, 4000);
}
/* ── 방문수 집계: 같은 창에서는 페이지마다 한 번만 기록 (개인정보·기기 식별값 없음) ── */
function recordVisit() {
  if (IS_PREVIEW) return;
  const page = document.body.dataset.page || ''; if (!page) return;
  try { const k = 'banjjak_visit_' + page; if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1'); } catch (e) {}
  const ad = currentAd(); const isAd = Object.keys(ad).length > 0;
  const source = ad.utm_source || (ad.n_media || ad.n_keyword || ad.NaPm ? 'naver' : ad.gclid ? 'google' : '');
  try { fetch(CONFIG.supabaseUrl + '/rest/v1/rpc/record_page_visit', { method: 'POST', keepalive: true, headers: { apikey: CONFIG.supabaseKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_page: page, p_is_ad: isAd, p_source: source }) }).catch(() => {}); } catch (e) {}
}
/* ── 시작: 게시된 내용 불러오기 (관리자 페이지에서 수정한 내용) ── */
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
function merge(def, over) { if (!isObj(def) || !isObj(over)) return over === undefined ? def : over; const o = Object.assign({}, def); Object.keys(over).forEach(k => { o[k] = merge(def[k], over[k]); }); return o; }
function start(content) {
  C = isObj(content) ? merge(DEFAULTS, content) : DEFAULTS;
  bindText(); bindLists(); bindSite();
  quoteApi = Quote(get(C, 'quote.' + (document.body.dataset.qkey || document.body.dataset.page)));
  setupTracking();
  recordVisit();
  landing();
  heroSlides();
  motion();
  document.documentElement.classList.add('ready');
}
async function loadPublished() {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 2500);
  try {
    const r = await fetch(CONFIG.supabaseUrl + '/rest/v1/site_content?id=eq.published&select=content', { signal: ctrl.signal, headers: { apikey: CONFIG.supabaseKey } });
    if (!r.ok) return null; const rows = await r.json(); return rows && rows[0] ? rows[0].content : null;
  } catch (e) { return null; } finally { clearTimeout(t); }
}
/* ── 관리자 미리보기: 편집 중인 항목의 노출 위치 표시 ── */
function pvToast(t) {
  let el = $('#pvToast'); if (!el) { el = document.createElement('div'); el.id = 'pvToast'; document.body.append(el); }
  el.textContent = t; el.className = 'show'; clearTimeout(pvToast.t); pvToast.t = setTimeout(() => { el.className = ''; }, 2600);
}
function locate(f, quiet) {
  if (!f || !f.path) return;
  $$('.pv-hi').forEach(x => x.classList.toggle('pv-hi', false));
  const path = f.path, label = f.label || '선택한 항목';
  if (/^quote\./.test(path)) {
    if (!quoteApi) { pvToast('이 페이지에는 견적 질문지가 없습니다.'); return; }
    if (f.hidden) { pvToast('숨긴 질문은 고객에게 보이지 않습니다.'); return; }
    if (!quoteApi.goto(f.stepId)) pvToast('이 질문은 지금 미리보기에 없습니다.');
    return;
  }
  if (quoteApi && $('#quote.open')) quoteApi.close();
  let els = [];
  const special = [['site.kakaoUrl', '[data-kakao]'], ['site.blogUrl', '[data-blog]'], ['site.business', '#bizinfo'], ['site.phone', '#bizinfo'], ['site.region', '#bizinfo'], ['banner', '#banner']];
  special.forEach(([p, sel]) => { if (!els.length && (path === p || path.startsWith(p + '.'))) els = $$(sel); });
  if (!els.length) {
    let p = path;
    while (p) { els = $$(`[data-c="${p}"],[data-path="${p}"],[data-r$=":${p}"]`); if (els.length) break; p = p.includes('.') ? p.slice(0, p.lastIndexOf('.')) : ''; }
    const c = els[0];
    if (c && c.matches('[data-r]')) {
      const kind = c.dataset.r.split(':')[0];
      if (kind === 'extra') els = [c.children[/excluded/i.test(path) ? 1 : 0] || c];
      else if (f.index != null) {
        if (kind === 'types') { const tab = $$('.tab', c)[f.index]; if (tab) tab.click(); els = [c]; }
        else { const host = kind === 'cases' ? (c.querySelector('.case-grid') || c) : c; if (kind === 'cases') { const all = $('.chip', c); if (all) all.click(); } const ch = host.children[f.index]; if (ch) { if (ch.tagName === 'DETAILS') ch.open = true; els = [ch]; } }
      }
    }
  }
  els = els.filter(x => x.offsetParent !== null || getComputedStyle(x).position === 'fixed');
  if (!els.length) { pvToast(path.startsWith('banner') ? '배너가 꺼져 있거나 문구가 없어 지금은 보이지 않습니다.' : `"${label}"은(는) 이 화면에 표시되지 않습니다.`); return; }
  els.forEach(x => { x.classList.add('in'); x.classList.add('pv-hi'); });
  els[0].scrollIntoView({ behavior: quiet ? 'instant' : 'smooth', block: 'center' });
  pvToast(`📍 "${label}" 표시 위치`);
}
const params = new URLSearchParams(location.search);
if (params.get('preview') === '1' && window.parent !== window) {
  // 관리자 미리보기: 같은 사이트의 관리자 화면이 보낸 임시 내용으로 그립니다(저장되지 않음).
  let started = false;
  addEventListener('message', e => {
    if (e.origin !== location.origin) return; const d = e.data || {};
    if (d.type === 'banjjak-preview' && isObj(d.content) && !started) {
      started = true; start(d.content);
      if (d.scrollY) requestAnimationFrame(() => window.scrollTo({ top: d.scrollY, behavior: 'instant' }));
      if (d.focus) setTimeout(() => locate(d.focus, true), 120);
    } else if (d.type === 'banjjak-locate' && started) locate(d.focus);
  });
  window.parent.postMessage({ type: 'banjjak-preview-ready' }, location.origin);
  setTimeout(() => { if (!started) { started = true; start(null); } }, 4000);
} else {
  loadPublished().then(start);
}
})();
