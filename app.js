'use strict';
/* ระบบจัดการครุภัณฑ์ — หน้าเว็บ */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return localStorage.getItem('krupan.' + k) || ''; } catch { return ''; } },
  set(k, v) { try { v ? localStorage.setItem('krupan.' + k, v) : localStorage.removeItem('krupan.' + k); } catch { /* ใช้ต่อได้โดยไม่จำค่า */ } },
};
const FIELDS = [
  ['acquired', 'วันที่ได้มา'], ['year', 'ปีงบประมาณ'], ['category', 'ประเภทครุภัณฑ์'], ['kind', 'ชนิดครุภัณฑ์'],
  ['no', 'เลขที่ครุภัณฑ์'], ['name', 'รายการครุภัณฑ์'], ['price', 'ราคาต่อหน่วย'], ['source', 'แหล่งที่มาของครุภัณฑ์'],
  ['sourceNo', 'เลขครุภัณฑ์จากแหล่งที่มา'], ['dept', 'ครุภัณฑ์ประจำอยู่ที่'], ['life', 'อายุการใช้งาน (ปี)'],
  ['status', 'สภาพปัจจุบัน'], ['person', 'ผู้รับผิดชอบ'],
];
const LABEL = Object.fromEntries(FIELDS);
const LOOK = {
  years: ['ปีงบประมาณ', 'year'], categories: ['ประเภทครุภัณฑ์', 'category'], kinds: ['ชนิดครุภัณฑ์', 'kind'],
  sources: ['แหล่งที่มา', 'source'], depts: ['ส่วนงาน', 'dept'], statuses: ['สภาพปัจจุบัน', 'status'], persons: ['ผู้รับผิดชอบ', 'person'],
};
const REQUIRED = FIELDS.map(f => f[0]).filter(f => f !== 'sourceNo');
const EXEC_RE = /^https:\/\/script\.google\.com\/(a\/macros\/[^/]+|macros)\/s\/[\w-]+\/exec$/;
const execOk = u => EXEC_RE.test(u) || (window.KRUPAN_TEST && /^http:\/\/localhost/.test(u));

const S = { user: null, orgName: '', dateFmt: undefined, lookups: {}, assets: [], filter: { status: '*' }, q: '', sel: new Set(), shown: 100 };

// ---------- เชื่อมต่อฐานข้อมูล ----------
const BASE = String(window.KRUPAN_API_URL || '').trim();
let apiUrl = store.get('base') === BASE && store.get('api') ? store.get('api') : BASE;
function setApi(url) { apiUrl = url; store.set('base', BASE); store.set('api', url === BASE ? '' : url); }

async function call(url, body) {
  let res;
  try {
    res = await fetch(url, { method: 'POST', body: JSON.stringify(body) });
    return JSON.parse(await res.text());
  } catch {
    const e = new Error('เชื่อมต่อฐานข้อมูลไม่ได้ ตรวจสอบอินเทอร์เน็ต หรือการ Deploy ของ script.gs'); e.code = 'NET'; throw e;
  }
}
async function api(action, data = {}, hops = 0) {
  const r = await call(apiUrl, { ...data, action, token: store.get('token') });
  if (r.ok) return r.data;
  if (r.code === 'MOVED' && execOk(r.url) && r.url !== apiUrl && hops < 5) {
    setApi(r.url); store.set('token', '');
    if (['ping', 'login', 'load'].includes(action)) return api(action, data, hops + 1);
    S.user = null; location.hash = '#/login';
    throw new Error('ฐานข้อมูลย้ายไปที่ใหม่แล้ว กรุณาเข้าสู่ระบบอีกครั้ง');
  }
  if (r.code === 'AUTH') { store.set('token', ''); S.user = null; if (action === 'load') return api(action, data, hops + 1); location.hash = '#/login'; }
  const e = new Error(r.error || 'เกิดข้อผิดพลาด'); e.code = r.code; throw e;
}
async function apiTo(url, action, data) {
  const r = await call(url, { ...data, action });
  if (!r.ok) { const e = new Error(r.error || 'เกิดข้อผิดพลาด'); e.code = r.code; throw e; }
  return r.data;
}
async function load() { Object.assign(S, await api('load')); reorder(); }
async function derive(username, pass) {
  if (!crypto.subtle) throw new Error('ต้องเปิดหน้าเว็บผ่าน https');
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 150000, salt: enc.encode('krupan:' + username.trim().toLowerCase()) }, key, 256);
  return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// ---------- ตัวช่วย ----------
let toastT;
function toast(msg, bad) { const t = $('#toast'); t.textContent = msg; t.className = 'show' + (bad ? ' bad' : ''); clearTimeout(toastT); toastT = setTimeout(() => t.className = '', bad ? 7000 : 3000); }
async function busy(btn, fn) {
  if (btn && btn.disabled) return;
  const old = btn && btn.innerHTML; $('#toast').className = '';
  if (btn) { btn.disabled = true; btn.textContent = 'กำลังทำงาน…'; }
  try { return await fn(); } catch (e) { toast(e.message, true); } finally { if (btn) { btn.disabled = false; btn.innerHTML = old; } }
}
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
/** รูปแบบวันที่ของระบบ เช่น dmb|short = วัน เดือน(ย่อ) ปี พ.ศ. (ในชีตเก็บเป็น ค.ศ. ปปปป-ดด-วว เสมอ) */
const okParts = p => /^[dmbc]{3}$/.test(p) && p.includes('d') && p.includes('m') && p.includes('b') !== p.includes('c');
function fmtOf(f) { const [p, st] = String(f || '').split('|'); return okParts(p) ? { p, st: ['short', 'full', 'num'].includes(st) ? st : 'short' } : { p: 'dmb', st: 'short' }; }
function thDate(iso, f = S.dateFmt) {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(iso || ''); if (!m) return '';
  const { p, st } = fmtOf(f), v = { d: st === 'num' ? m[3] : +m[3], m: st === 'num' ? m[2] : (st === 'full' ? MONTHS_FULL : MONTHS)[m[2] - 1], b: +m[1] + 543, c: m[1] };
  return [...p].map(k => v[k]).join(st === 'num' ? '/' : ' ');
}
function thTime(iso) { const d = new Date(iso); return isNaN(d) ? '' : `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear() + 543} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} น.`; }
function months(iso) {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(iso || ''); if (!m) return null;
  const n = new Date(); let k = (n.getFullYear() - m[1]) * 12 + n.getMonth() + 1 - m[2]; if (n.getDate() < +m[3]) k--; return Math.max(0, k);
}
function ageText(iso) { const k = months(iso); return k === null ? '' : `${Math.floor(k / 12)} ปี ${k % 12} เดือน`; }
function overLife(a) { const k = months(a.acquired); return k !== null && Number(a.life) > 0 && k >= a.life * 12; }
function fiscal(iso) { const m = /^(\d{4})-(\d\d)/.exec(iso || ''); return m ? String(+m[1] + 543 + (+m[2] >= 10 ? 1 : 0)) : ''; }
function isoDate(y, m, d) {
  if (y > 2400) y -= 543;
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && y < 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : '';
}
const arab = s => String(s ?? '').replace(/[๐-๙]/g, d => d.charCodeAt(0) - 0x0E50);
const normNo = s => arab(s).replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\s+/g, '');
const money = v => v === '' || v == null ? '' : Number(v).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const missing = a => S.user ? REQUIRED.filter(f => a[f] === '' || a[f] == null) : [];
const isAdmin = () => S.user && S.user.role === 'admin';
const opts = (kind, val, blank) => `<option value="">${esc(blank)}</option>` + (S.lookups[kind] || []).map(x => `<option${x.name === val ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
function chip(st) { if (!st) return '<span class="st none">ไม่ระบุสภาพ</span>'; const i = (S.lookups.statuses || []).findIndex(x => x.name === st); return `<span class="st s${i % 5}">${esc(st)}</span>`; }
function loadLib(src) { return new Promise((ok, no) => { if ($(`script[src="${src}"]`)?.dataset.ok) return ok(); const s = document.createElement('script'); s.src = src; s.onload = () => { s.dataset.ok = 1; ok(); }; s.onerror = () => { s.remove(); no(new Error('โหลดส่วนประกอบไม่สำเร็จ กรุณาลองใหม่')); }; document.head.append(s); }); }
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); } catch {
    const a = document.createElement('textarea'); a.value = t; document.body.append(a); a.select(); const ok = document.execCommand('copy'); a.remove();
    if (!ok) throw new Error('คัดลอกไม่สำเร็จ กรุณาใช้ปุ่มดาวน์โหลดแทน');
  }
}
function download(name, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
const ICON = {
  list: 'M4 6h16M4 12h16M4 18h10', scan: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16',
  plus: 'M12 5v14M5 12h14', print: 'M7 9V4h10v5M7 17H4v-7h16v7h-3M7 14h10v6H7z', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4', down: 'M12 4v11M7 11l5 5 5-5M5 20h14', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20c1-4 4-5 7-5s6 1 7 5',
};
const svg = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON[n]}"/></svg>`;

// ---------- ติดตั้งเป็นแอป (PWA) ----------
const APP_VERSION = '1.14', SCRIPT_VERSION = '1.4';
let installEvt = null;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
addEventListener('appinstalled', () => { installEvt = null; vInstalled(); });
// คอมพิวเตอร์: Chrome ย้ายแท็บนี้เข้าไปในหน้าต่างแอปให้เอง จึงเข้าระบบต่อได้เลย
matchMedia('(display-mode: standalone)').addEventListener('change', e => { if (e.matches && $('#installed, #skip')) enterApp(); });
function enterApp() { history.replaceState(null, '', location.pathname + '#/list'); S.ready = true; boot(); }
function vInstalled() {
  if (standalone()) return enterApp();
  S.ready = false;
  const android = /Android/i.test(navigator.userAgent), url = location.origin + location.pathname;
  // ลิงก์แบบ intent ขอให้ Android เปิดแอปที่เพิ่งติดตั้ง ถ้าเปิดไม่ได้จะกลับมาที่เว็บ
  const open = `intent://${location.host}${location.pathname}#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=${encodeURIComponent(url)};end`;
  $('#app').innerHTML = `<div class="center" id="installed" style="margin-top:4vh;text-align:center"><img class="logo" src="logo.png" alt="ครุภัณฑ์ ธนารักษ์พื้นที่กาญจนบุรี"><h1>ติดตั้งแอปแล้ว</h1>
    <p class="soft">${android ? 'ถ้ากดแล้วยังไม่เปิดเป็นแอป ให้รอสักครู่ แล้วแตะไอคอน "ครุภัณฑ์" บนหน้าจอโทรศัพท์' : 'เปิดจากไอคอน "ครุภัณฑ์" บนเครื่อง แล้วปิดหน้านี้ได้เลย'}</p>
    ${android ? `<a class="btn" id="openapp" href="${esc(open)}" style="width:100%;min-height:64px;font-size:1.25rem;font-weight:600;background:var(--scan);border-color:var(--scan);color:#2b1f00">เปิดแอป</a>` : ''}
    <p style="margin-top:18px"><a href="#/list" id="stay">ใช้งานในเบราว์เซอร์ต่อ</a></p></div>`;
  $('#stay').onclick = e => { e.preventDefault(); enterApp(); };
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* ใช้เป็นเว็บปกติได้ */ });
const installBar = () => standalone() || !S.user ? '' : `<a href="#/install" data-install class="ibar" style="display:none;align-items:center;justify-content:center;gap:8px;min-height:48px;margin-bottom:14px;border-radius:8px;background:var(--scan);color:#2b1f00;font-weight:600;text-decoration:none"><span style="width:22px;height:22px;display:inline-flex">${svg('down')}</span>ติดตั้งแอปบนเครื่องนี้</a>`;
const installCard = () => '<div id="inst"></div>';
function bindInstall() {
  const b = $('#inst'); if (!b || standalone()) return;
  b.innerHTML = `<a href="#/install" data-install class="btn" style="width:100%;border-color:var(--brand);color:var(--brand);font-weight:600">ติดตั้งแอป</a><p class="soft small" style="text-align:center">รุ่น ${APP_VERSION}</p>`;
}
function say(h) {
  const d = document.createElement('dialog');
  d.style.cssText = 'border:0;border-radius:12px;padding:22px;max-width:min(92vw,420px);color:var(--ink)';
  d.innerHTML = `<h2>ติดตั้งแอป</h2><div>${h}</div><form method="dialog" style="margin-top:16px"><button class="btn pri" style="width:100%">เข้าใจแล้ว</button></form>`;
  d.onclose = () => d.remove(); document.body.append(d); d.showModal();
}
/** หน้าติดตั้งโดยตรง (…/#/install) มีปุ่มเดียว เปิดได้ทันทีไม่ต้องรอฐานข้อมูล */
function vInstallPage() {
  S.ready = false;
  const line = /\bLine\//i.test(navigator.userAgent);
  $('#app').innerHTML = `<div class="center" style="margin-top:4vh;text-align:center"><img class="logo" src="logo.png" alt="ครุภัณฑ์ ธนารักษ์พื้นที่กาญจนบุรี">
    ${isIOS() && !line ? `<div class="card" style="text-align:left"><h2>ติดตั้งบน iPhone / iPad</h2><ol class="steps" style="font-size:1.1rem"><li>กดปุ่มแชร์ <svg viewBox="0 0 24 24" width="26" height="26" style="vertical-align:-6px" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2"/></svg> ของเบราว์เซอร์</li><li>เลื่อนลง เลือก <b>เพิ่มไปยังหน้าจอโฮม</b></li><li>กด <b>เพิ่ม</b> ที่มุมขวาบน</li><li style="margin-bottom:0">ปิดหน้านี้ แล้วแตะไอคอน <b>ครุภัณฑ์</b> บนหน้าจอโฮม</li></ol></div>`
      : '<a href="#/install" data-install class="btn" style="width:100%;min-height:64px;font-size:1.25rem;font-weight:600;background:var(--scan);border-color:var(--scan);color:#2b1f00">ติดตั้งแอป</a>'}
    <p style="margin-top:18px"><a href="#/list" id="skip">ใช้งานผ่านเว็บโดยไม่ติดตั้ง</a></p></div>`;
  $('#skip').onclick = e => { e.preventDefault(); enterApp(); };
}
let installing = false;
async function doInstall() {
  if (installing) return; installing = true;
  try {
    const ua = navigator.userAgent;
    if (/\bLine\//i.test(ua)) { // เบราว์เซอร์ใน LINE ติดตั้งแอปไม่ได้ ให้เปิดเบราว์เซอร์จริงของเครื่อง
      location.href = location.pathname + '?openExternalBrowser=1#/install'; return;
    }
    if (/FBAN|FBAV|Instagram/i.test(ua)) return say('เบราว์เซอร์ในแอปนี้ติดตั้งไม่ได้ ให้กดเมนู ⋯ แล้วเลือกเปิดใน Chrome หรือ Safari จากนั้นกด "ติดตั้งแอป" อีกครั้ง');
    if (isIOS()) return say('<b>iPhone / iPad ต้องเพิ่มเองอีก 2 ขั้น</b><ol style="margin:6px 0 0;padding-left:1.4rem"><li>กดปุ่มแชร์ <svg viewBox="0 0 24 24" width="20" height="20" style="vertical-align:-4px" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2"/></svg> ของเบราว์เซอร์</li><li>เลือก "เพิ่มไปยังหน้าจอโฮม" แล้วกด "เพิ่ม"</li></ol>');
    if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|Edg|Firefox/.test(ua)) return say('ใน Safari บน Mac ให้ไปที่เมนู ไฟล์ แล้วเลือก "เพิ่มไปยัง Dock"');
    if (!installEvt) toast('กำลังเตรียมติดตั้ง…');
    for (let i = 0; i < 15 && !installEvt; i++) await new Promise(ok => setTimeout(ok, 200)); // เผื่อเบราว์เซอร์ยังเตรียมไม่เสร็จ
    $('#toast').className = '';
    if (!installEvt) return say('เบราว์เซอร์ยังไม่เปิดหน้าต่างติดตั้งให้ อาจติดตั้งแอปไว้แล้ว ให้ดูไอคอน "ครุภัณฑ์" ในเครื่องก่อน ถ้ายังไม่มี ให้เปิดเมนู ⋮ ของ Chrome หรือ Edge แล้วเลือก "ติดตั้งแอป" หรือ "เพิ่มลงในหน้าจอหลัก"');
    const e = installEvt; installEvt = null;
    try { await e.prompt(); await e.userChoice; } catch { say('เปิดหน้าต่างติดตั้งไม่สำเร็จ กรุณารีเฟรชหน้าแล้วกดอีกครั้ง'); }
  } finally { installing = false; }
}
document.addEventListener('click', e => { if (e.target.closest('[data-install]')) { e.preventDefault(); doInstall(); } });

// ---------- โครงหน้าและเส้นทาง ----------
let leave = null;
function page(html, on) {
  const nav = [['list', 'รายการ', 'list']];
  if (S.user) nav.push(['new', 'เพิ่ม', 'plus'], ['labels', 'พิมพ์ป้าย', 'print']);
  nav.push(S.user ? ['settings', 'ตั้งค่า', 'gear'] : ['login', 'เข้าสู่ระบบ', 'user']);
  const a = ([h, t, i], c) => `<a href="#/${h}" class="${c || ''} ${on === h ? 'on' : ''}">${svg(i)}${t}</a>`;
  $('#app').innerHTML = `<style>@media(max-width:820px){.inst-u{display:none}.ibar{display:flex!important}}</style><div class="shell"><nav class="side" aria-label="เมนูหลัก">
    <div class="org"><img src="icon-192.png" alt=""><b>ระบบครุภัณฑ์</b><span>${esc(S.orgName)}</span></div>
    ${a(['scan', 'สแกน', 'scan'], 'scan')}${nav.map(x => a(x)).join('')}${standalone() ? '' : `<a href="#/install" data-install class="${S.user ? 'inst-u' : ''}">${svg('down')}ติดตั้งแอป</a>`}
    <div class="who">${S.user ? `${esc(S.user.name)}<br><a href="#/account" style="display:inline;padding:0;text-decoration:underline">บัญชีของฉัน</a>` : 'ผู้เยี่ยมชม'}</div></nav><main>${installBar()}${html}</main></div>`;
}
const routes = { list: vList, a: vAsset, new: () => vForm(), edit: vForm, scan: vScan, labels: vLabels, settings: vSettings, login: vLogin, account: vAccount };
const GUEST = ['list', 'a', 'scan', 'login'];
async function go() {
  if (leave) { const f = leave; leave = null; await f(); }
  const [r = 'list', arg] = decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('/');
  const name = routes[r] ? r : 'list';
  if (!S.user && !GUEST.includes(name)) { store.set('next', location.hash); location.replace('#/login'); return; }
  scrollTo(0, 0);
  routes[name](arg);
}
async function boot() {
  if (/^#\/install/.test(location.hash) && !standalone()) return vInstallPage();
  $('#app').innerHTML = '<div class="center soft">กำลังเชื่อมต่อฐานข้อมูล…</div>';
  try {
    const p = await api('ping');
    if (!p.initialized) return vInstall(true);
    await load(); go();
  } catch (e) { vInstall(false, e.message); }
}
addEventListener('hashchange', () => { if (S.ready !== false) go(); });

// ---------- ติดตั้งครั้งแรก ----------
async function scriptText(sheetId) {
  let key = store.get('key');
  if (!key) { key = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join(''); store.set('key', key); }
  const r = await fetch('script.gs', { cache: 'no-store' }); if (!r.ok) throw new Error('ไม่พบไฟล์ script.gs บนเว็บ กรุณาอัปโหลดให้ครบ');
  return (await r.text()).replace(/const SHEET_ID = '[^']*'/, `const SHEET_ID = '${sheetId}'`).replace(/const SETUP_KEY = '[^']*'/, `const SETUP_KEY = '${key}'`);
}
const sheetIdOf = s => (/\/spreadsheets\/d\/([\w-]{20,})/.exec(s) || /^([\w-]{20,})$/.exec(String(s).trim()) || [])[1] || '';
const FIRST_SHEET = 'https://docs.google.com/spreadsheets/d/1lihxwk7y8MhUv8ZEk3Z0ygL08KnMuwlhPNKlMENjuY8/edit';
function vInstall(ready, err) {
  S.ready = false;
  $('#app').innerHTML = `<div class="center" style="max-width:640px;margin-top:3vh"><img class="logo" src="logo.png" alt=""><h1>${ready ? 'สร้างแอดมินคนแรก' : 'ยังเชื่อมต่อฐานข้อมูลไม่ได้'}</h1><br>
  ${ready ? `<form class="card grid" id="first">
    <label class="f wide"><span>ชื่อหน่วยงาน</span><input name="orgName" placeholder="แสดงบนป้ายครุภัณฑ์"></label>
    <label class="f"><span>ชื่อ-สกุล</span><input name="name" required></label>
    <label class="f"><span>ชื่อผู้ใช้</span><input name="username" required pattern="[A-Za-z0-9._\\-]{3,30}" autocapitalize="none" autocomplete="username"><small>a-z และตัวเลข 3 ตัวขึ้นไป</small></label>
    <label class="f"><span>รหัสผ่าน</span><input name="pass" type="password" minlength="8" required autocomplete="new-password"><small>อย่างน้อย 8 ตัว</small></label>
    <label class="f"><span>รหัสผ่านอีกครั้ง</span><input name="pass2" type="password" required autocomplete="new-password"></label>
    <label class="f wide"><span>รหัสติดตั้ง</span><input name="key" required value="${esc(store.get('key'))}"><small>ค่า SETUP_KEY ใน script.gs ระบบใส่ให้แล้วถ้าใช้เครื่องเดิมที่คัดลอกสคริปต์</small></label>
    <button class="btn pri wide">สร้างฐานข้อมูลและเข้าใช้งาน</button></form>
    <details class="card"><summary><b>ไม่มีรหัสติดตั้ง หรือระบบแจ้งว่ารหัสไม่ตรง</b></summary><p>คัดลอกสคริปต์ชุดที่มีรหัสแล้วไปวางทับโค้ดเดิมใน Apps Script จากนั้น Deploy เป็น "เวอร์ชันใหม่" ของรายการเดิม แล้วรีเฟรชหน้านี้</p>
    <label class="f"><span>ลิงก์ Google Sheet</span><input id="fsheet" value="${FIRST_SHEET}"></label><div class="row" style="margin-top:10px"><button type="button" class="btn" id="fcopy">คัดลอก script.gs</button><button type="button" class="btn" id="fdown">ดาวน์โหลด</button></div></details>`
    : `<p class="note bad">${esc(err)}</p><p><button class="btn pri" id="retry">ลองเชื่อมต่ออีกครั้ง</button></p>
    <details class="card"><summary><b>สำหรับแอดมิน: ติดตั้งครั้งแรก</b></summary><br><ol class="steps">
    <li>ลิงก์ Google Sheet ที่ใช้เก็บข้อมูล<input id="fsheet" value="${FIRST_SHEET}"></li>
    <li>คัดลอกสคริปต์ แล้ววางทับโค้ดเดิมทั้งหมดใน Apps Script<div class="row" style="margin-top:6px"><button class="btn" id="fcopy">คัดลอก script.gs</button><button class="btn" id="fdown">ดาวน์โหลด</button></div></li>
    <li>ใน Apps Script ไปที่ ทำให้ใช้งานได้ → จัดการการทำให้ใช้งานได้ → แก้ไข → เวอร์ชันใหม่ ตั้งค่าเรียกใช้ในฐานะ "ฉัน" และผู้มีสิทธิ์เข้าถึง "ทุกคน"</li>
    <li>ตรวจว่าลิงก์ Deploy ตรงกับที่อยู่ใน config.js<span class="url">${esc(BASE)}</span></li>
    <li>กลับมาหน้านี้แล้วกด "ลองเชื่อมต่ออีกครั้ง"</li></ol></details>`}`;
  if (!ready && !navigator.onLine) { $('details').remove(); $('.note.bad').textContent = 'ไม่มีอินเทอร์เน็ต ระบบต้องต่ออินเทอร์เน็ตเพื่ออ่านและบันทึกข้อมูล'; }
  if (!ready) $('#retry').onclick = () => { S.ready = true; boot(); };
  if ($('#fcopy')) {
    const txt = () => { const id = sheetIdOf($('#fsheet').value); if (!id) throw new Error('ลิงก์ Google Sheet ไม่ถูกต้อง'); return scriptText(id); };
    $('#fcopy').onclick = e => busy(e.target, async () => { await copyText(await txt()); if ($('[name=key]')) $('[name=key]').value = store.get('key'); toast('คัดลอกแล้ว นำไปวางใน Apps Script'); });
    $('#fdown').onclick = e => busy(e.target, async () => { download('script.gs.txt', await txt()); if ($('[name=key]')) $('[name=key]').value = store.get('key'); });
  }
  if (!ready) return;
  $('#first').onsubmit = ev => {
    ev.preventDefault(); const f = Object.fromEntries(new FormData(ev.target));
    busy($('button', ev.target), async () => {
      if (f.pass !== f.pass2) throw new Error('รหัสผ่านสองช่องไม่ตรงกัน');
      const r = await api('createFirstAdmin', { key: f.key.trim(), orgName: f.orgName, name: f.name, username: f.username, pass: await derive(f.username, f.pass) });
      store.set('token', r.token); S.ready = true; await load(); location.hash = '#/settings/years'; go();
    });
  };
}

// ---------- เข้าสู่ระบบ ----------
function vLogin() {
  page(`<div class="center" style="margin:2vh auto"><img class="logo" src="logo.png" alt="ครุภัณฑ์ ธนารักษ์พื้นที่กาญจนบุรี"><h1>เข้าสู่ระบบ</h1><p class="soft">ต้องเข้าสู่ระบบก่อนจึงแก้ไขข้อมูลครุภัณฑ์ได้</p>
  <form class="card grid" id="lf"><label class="f wide"><span>ชื่อผู้ใช้</span><input name="u" required autocapitalize="none" autocomplete="username"></label>
  <label class="f wide"><span>รหัสผ่าน</span><input name="p" type="password" required autocomplete="current-password"></label><button class="btn pri wide">เข้าสู่ระบบ</button></form>${installCard()}</div>`, 'login'); bindInstall();
  $('#lf').onsubmit = ev => {
    ev.preventDefault(); const f = new FormData(ev.target);
    busy($('button', ev.target), async () => {
      const r = await api('login', { username: f.get('u'), pass: await derive(f.get('u'), f.get('p')) });
      store.set('token', r.token); await load();
      const n = store.get('next'); store.set('next', ''); location.hash = n && n !== '#/login' ? n : '#/list';
    });
  };
}
function vAccount() {
  page(`<div class="head"><h1>บัญชีของฉัน</h1><button class="btn" id="out">ออกจากระบบ</button></div>
  <div class="card"><b>${esc(S.user.name)}</b><br><span class="soft">${esc(S.user.username)} · ${isAdmin() ? 'แอดมิน' : 'เจ้าหน้าที่'}</span></div>
  <form class="card grid" id="pf"><h2 class="wide">เปลี่ยนรหัสผ่าน</h2><label class="f"><span>รหัสผ่านเดิม</span><input name="o" type="password" required autocomplete="current-password"></label>
  <label class="f"><span>รหัสผ่านใหม่</span><input name="n" type="password" minlength="8" required autocomplete="new-password"><small>อย่างน้อย 8 ตัว</small></label><div class="wide"><button class="btn pri">เปลี่ยนรหัสผ่าน</button></div></form>${installCard()}`, 'account'); bindInstall();
  $('#out').onclick = async () => { store.set('token', ''); S.user = null; S.sel.clear(); try { await load(); } catch (e) { toast(e.message, true); } location.hash = '#/list'; };
  $('#pf').onsubmit = ev => {
    ev.preventDefault(); const f = new FormData(ev.target), u = S.user.username;
    busy($('button', ev.target), async () => { const r = await api('changePassword', { oldPass: await derive(u, f.get('o')), pass: await derive(u, f.get('n')) }); store.set('token', r.token); ev.target.reset(); toast('เปลี่ยนรหัสผ่านแล้ว'); });
  };
}

// ---------- รายการครุภัณฑ์ ----------
// ---------- ตัวกรอง (ใช้ทั้งหน้ารายการและหน้าพิมพ์ป้าย) ----------
const F_LOOK = [['years', 'year'], ['categories', 'category'], ['kinds', 'kind'], ['sources', 'source'], ['depts', 'dept'], ['persons', 'person']];
const F_TEXT = [['no', 'เลขที่ครุภัณฑ์'], ['name', 'รายการครุภัณฑ์'], ['sourceNo', 'เลขครุภัณฑ์จากแหล่งที่มา']];
const F_NUM = [['seq', 'ลำดับที่'], ['price', 'ราคาต่อหน่วย (บาท)'], ['life', 'อายุการใช้งาน (ปี)'], ['age', 'อายุการใช้งานปัจจุบัน (ปี)']];
// ---------- เลขที่ครุภัณฑ์ชั่วคราว: ขึ้นต้นด้วย TMP- ใช้ระหว่างรอเลขจริง ----------
const isTemp = no => /^TMP-/i.test(String(no || ''));
const asTemp = no => isTemp(no) ? String(no).toUpperCase() : 'TMP-' + no;
function nextTemp(taken = []) {
  const y = new Date().getFullYear() + 543, used = new Set([...S.assets.map(a => noKey(a.no)), ...taken.map(noKey)]);
  for (let i = 1; ; i++) { const n = `TMP-${y}-${String(i).padStart(4, '0')}`; if (!used.has(n)) return n; }
}
const tempTag = no => isTemp(no) ? ' <span class="st s1">เลขชั่วคราว</span>' : '';
/** หน้าต่างถามแบบมีปุ่มให้เลือก คืนค่าปุ่มที่กด หรือ null ถ้าปิด */
function ask(title, html, buttons) {
  return new Promise(ok => {
    const d = document.createElement('dialog'); let v = null;
    d.style.cssText = 'border:0;border-radius:12px;padding:22px;max-width:min(94vw,480px);color:var(--ink)';
    d.innerHTML = `<h2>${title}</h2><div>${html}</div><div style="display:grid;gap:8px;margin-top:16px">${buttons.map(([k, t, c]) => `<button class="btn ${c || ''}" data-v="${k}" style="justify-content:flex-start;text-align:left;min-height:52px">${t}</button>`).join('')}<button class="btn" data-v="">ยกเลิก</button></div>`;
    $$('[data-v]', d).forEach(b => b.onclick = () => { v = b.dataset.v || null; d.close(); });
    d.onclose = () => { d.remove(); ok(v); }; document.body.append(d); d.showModal();
  });
}
const F_FLAG = { miss: 'ข้อมูลยังไม่ครบ', old: 'เกินอายุการใช้งาน', ok: 'ยังไม่เกินอายุการใช้งาน', dup: 'เลขที่ครุภัณฑ์ซ้ำกัน', temp: 'เลขที่ครุภัณฑ์ชั่วคราว' };
const canSee = k => S.user || !['price', 'person', 'sourceNo'].includes(k);
const numOf = (a, k) => k === 'age' ? (months(a.acquired) === null ? null : Math.floor(months(a.acquired) / 12)) : a[k] === '' || a[k] == null ? null : Number(a[k]);
const isMulti = t => /,|ถึง|~/.test(t);
function filtered(ignoreStatus, f = S.filter, text = S.q) {
  const q = arab(text).toLowerCase().split(/\s+/).filter(Boolean), nos = f.tno && isMulti(f.tno) ? new Set(parseNums(f.tno).found) : null;
  const has = v => v !== undefined && v !== '';
  const dups = f.flag === 'dup' ? new Set(dupGroups().flat()) : null;
  return sorted(S.assets.filter(a => (ignoreStatus || f.status === '*' || (a.status || '') === f.status)
    && F_LOOK.every(([, k]) => !f[k] || a[k] === f[k])
    && F_TEXT.every(([k]) => { const t = f['t' + k]; return !t || (k === 'no' && nos ? nos.has(a) : String(a[k] || '').toLowerCase().includes((k === 'name' ? t.trim() : normNo(t)).toLowerCase())); })
    && F_NUM.every(([k]) => { const lo = f[k + '0'], hi = f[k + '1']; if (!has(lo) && !has(hi)) return true; const v = numOf(a, k); return v !== null && (!has(lo) || v >= +lo) && (!has(hi) || v <= +hi); })
    && ((!f.date0 && !f.date1) || (a.acquired && (!f.date0 || a.acquired >= f.date0) && (!f.date1 || a.acquired <= f.date1)))
    && (!f.blank || a[f.blank] === '' || a[f.blank] == null)
    && (!f.flag || (f.flag === 'miss' ? missing(a).length : f.flag === 'dup' ? dups.has(a) : f.flag === 'temp' ? isTemp(a.no) : f.flag === 'old' ? overLife(a) : !overLife(a) && a.acquired && a.life !== ''))
    && q.every(w => [a.no, a.name, a.sourceNo, a.person, a.dept, a.kind].some(v => String(v || '').toLowerCase().includes(w)))));
}
/** เงื่อนไขที่ใช้อยู่ เป็นคู่ [ช่องที่ต้องล้าง, ข้อความ] */
function describe(f, fmt) {
  const out = [], rng = (lo, hi) => lo && hi ? (lo === hi ? lo : `${lo}–${hi}`) : lo ? `ตั้งแต่ ${lo}` : `ไม่เกิน ${hi}`;
  F_LOOK.forEach(([k, n]) => { if (f[n]) out.push([[n], `${LOOK[k][0]}: ${f[n]}`]); });
  F_TEXT.forEach(([k, t]) => { if (f['t' + k]) out.push([['t' + k], `${t}: ${f['t' + k]}`]); });
  if (f.date0 || f.date1) out.push([['date0', 'date1'], 'วันที่ได้มา: ' + rng(thDate(f.date0, fmt), thDate(f.date1, fmt))]);
  F_NUM.forEach(([k, t]) => { const s = x => x === undefined || x === '' ? '' : Number(x).toLocaleString('th-TH'), lo = s(f[k + '0']), hi = s(f[k + '1']); if (lo || hi) out.push([[k + '0', k + '1'], `${t}: ${rng(lo, hi)}`]); });
  if (f.blank) out.push([['blank'], `ยังไม่ได้กรอก: ${LABEL[f.blank]}`]);
  if (f.flag) out.push([['flag'], F_FLAG[f.flag]]);
  return out;
}
function filterHtml(f) {
  const v = k => esc(f[k] ?? ''), two = (k, t, type, x = '') => `<div class="f" role="group" aria-label="${t}"><span style="display:block;font-size:.9rem;font-weight:600;margin-bottom:4px">${t}</span><div style="display:flex;gap:6px;align-items:center"><input type="${type}" data-f="${k}0" value="${v(k + '0')}" ${x} aria-label="${t} จาก" placeholder="จาก"><span>–</span><input type="${type}" data-f="${k}1" value="${v(k + '1')}" ${x} aria-label="${t} ถึง" placeholder="ถึง"></div><small class="soft" id="fh-${k}"></small></div>`;
  return `<details class="card" id="fbox" style="margin:10px 0;padding:12px 16px" ${f.open ? 'open' : ''}><summary><b>ตัวกรองทุกช่องข้อมูล</b> <span id="fn"></span></summary>
  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,270px),1fr));gap:14px;margin-top:14px">
  ${F_LOOK.filter(x => canSee(x[1])).map(([k, n]) => `<label class="f"><span>${LOOK[k][0]}</span><select data-f="${n}">${opts(k, f[n], 'ทั้งหมด')}</select></label>`).join('')}
  ${F_TEXT.filter(x => canSee(x[0])).map(([k, t]) => `<label class="f"><span>${t}</span><input data-f="t${k}" value="${v('t' + k)}" autocomplete="off" placeholder="${k === 'no' ? 'บางส่วน หรือ 7440-501-0001 ถึง 0050' : 'พิมพ์บางส่วนได้'}"></label>`).join('')}
  ${two('date', 'วันที่ได้มา', 'date', 'style="padding:8px 5px;font-size:.875rem;min-width:0"')}${F_NUM.filter(x => canSee(x[0])).map(([k, t]) => two(k, t, 'number', 'min="0" step="any" inputmode="decimal" style="min-width:0"')).join('')}
  <label class="f"><span>ตรวจสอบ</span><select data-f="flag"><option value="">ทั้งหมด</option>${Object.entries(F_FLAG).filter(x => S.user || x[0] !== 'miss').map(([k, t]) => `<option value="${k}" ${f.flag === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
  ${S.user ? `<label class="f"><span>ช่องที่ยังไม่ได้กรอก</span><select data-f="blank"><option value="">ไม่ระบุ</option>${FIELDS.filter(x => x[0] !== 'no').map(([k, l]) => `<option value="${k}" ${f.blank === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}</div></details><div class="row" id="fchips" style="margin:0 0 10px"></div>`;
}
/** redraw = วาดเฉพาะรายการ, rebuild = วาดทั้งหน้าหลังล้างเงื่อนไข */
function bindFilter(f, redraw, rebuild) {
  const chips = () => {
    const d = describe(f); $('#fn').textContent = d.length ? `(ใช้อยู่ ${d.length} เงื่อนไข)` : '';
    $('#fchips').innerHTML = d.map((x, i) => `<button class="btn" data-fx="${i}" style="background:var(--tint)" aria-label="เอาเงื่อนไขออก ${esc(x[1])}">${esc(x[1])} ✕</button>`).join('') + (d.length > 1 ? '<button class="btn" id="fclr">ล้างตัวกรองทั้งหมด</button>' : '');
    $$('[data-fx]').forEach(b => b.onclick = () => { d[b.dataset.fx][0].forEach(k => delete f[k]); rebuild(); });
    if ($('#fclr')) $('#fclr').onclick = () => { d.forEach(x => x[0].forEach(k => delete f[k])); rebuild(); };
    $('#fh-date').textContent = f.date0 || f.date1 ? `${thDate(f.date0) || '…'} ถึง ${thDate(f.date1) || '…'}` : '';
  };
  $('#fbox').ontoggle = () => { f.open = $('#fbox').open; };
  $$('[data-f]').forEach(x => x[x.tagName === 'SELECT' || x.type === 'date' ? 'onchange' : 'oninput'] = () => {
    if (x.type === 'date' && +x.value.slice(0, 4) > 2400) x.value = isoDate(+x.value.slice(0, 4), +x.value.slice(5, 7), +x.value.slice(8)); // พิมพ์ปีเป็น พ.ศ.
    f[x.dataset.f] = x.value; chips(); redraw();
  });
  chips();
}
function vList() {
  const f = S.filter;
  page(`<div class="head"><h1>รายการครุภัณฑ์</h1><div class="row"><button class="btn" id="re">รีเฟรช</button>${S.user ? '<button class="btn" id="xls">ส่งออก Excel</button><button class="btn" id="plist">พิมพ์รายการ</button><a class="btn pri" href="#/new">เพิ่มครุภัณฑ์</a>' : ''}</div></div>
  <div class="tabs" id="tabs"></div>
  <input id="q" type="search" aria-label="ค้นหา" placeholder="ค้นหาเลขที่ ชื่อรายการ ${S.user ? 'ผู้รับผิดชอบ ' : ''}หรือสถานที่" value="${esc(S.q)}">
  ${filterHtml(f)}${sortHtml()}
  <div id="rows"></div>`, 'list');
  $('#q').oninput = e => { S.q = e.target.value; S.shown = 100; drawRows(); };
  bindSort(() => { S.shown = 100; drawRows(); });
  bindFilter(f, () => { S.shown = 100; drawRows(); }, () => { S.shown = 100; vList(); });
  $('#re').onclick = e => busy(e.target, async () => { await load(); vList(); });
  if ($('#xls')) $('#xls').onclick = e => busy(e.target, exportXlsx);
  if ($('#plist')) $('#plist').onclick = e => busy(e.target, printList).then(drawPrintBtn);
  drawRows();
}
function drawRows() {
  const all = filtered(true), f = S.filter, count = {};
  all.forEach(a => count[a.status || ''] = (count[a.status || ''] || 0) + 1);
  const tabs = [['*', 'ทั้งหมด', all.length], ...(S.lookups.statuses || []).map(s => [s.name, s.name, count[s.name] || 0])];
  if (count[''] || f.status === '') tabs.push(['', 'ไม่ระบุสภาพ', count[''] || 0]);
  $('#tabs').innerHTML = tabs.map(t => `<button class="${t[0] === f.status ? 'on' : ''}" aria-pressed="${t[0] === f.status}" data-s="${esc(t[0])}">${esc(t[1])} <b>${t[2]}</b></button>`).join('');
  $$('#tabs button').forEach(b => b.onclick = () => { f.status = b.dataset.s; S.shown = 100; S.sel.clear(); drawRows(); });
  const list = filtered(), vis = list.slice(0, S.shown), u = !!S.user;
  if (!list.length) { $('#rows').innerHTML = `<div class="card soft">${S.assets.length ? 'ไม่พบรายการตามเงื่อนไขนี้' : 'ยังไม่มีครุภัณฑ์ในระบบ' + (isAdmin() ? ' — <a href="#/settings/import">นำเข้าจาก Excel</a> หรือ <a href="#/new">เพิ่มทีละรายการ</a>' : S.user ? ' — <a href="#/new">เพิ่มครุภัณฑ์</a>' : '')}</div>`; return; }
  const val = list.reduce((s, a) => s + (Number(a.price) || 0), 0);
  $('#rows').innerHTML = `<p class="soft small" style="margin:6px 0">${list.length.toLocaleString()} รายการ${u ? ` · มูลค่ารวม ${money(val)} บาท` : ''}</p>
  <div class="tbl list"><table><thead><tr>${u ? '<th><input type="checkbox" id="all" aria-label="เลือกทั้งหมดตามเงื่อนไข"></th>' : ''}<th class="n">ลำดับที่</th><th>เลขที่ครุภัณฑ์</th><th>รายการ</th><th>สภาพ</th><th>ประจำอยู่ที่</th>${u ? '<th>ผู้รับผิดชอบ</th>' : ''}<th>อายุปัจจุบัน</th>${u ? '<th class="n">ราคา (บาท)</th>' : ''}</tr></thead><tbody>
  ${vis.map(a => { const m = missing(a).length; return `<tr data-id="${esc(a.id)}">${u ? `<td class="c"><input type="checkbox" aria-label="เลือก ${esc(a.no)}" ${S.sel.has(a.id) ? 'checked' : ''}></td>` : ''}
   <td class="n hm">${esc(a.seq)}</td><td class="no mono"><a href="#/a/${esc(a.id)}">${esc(a.no)}</a></td><td class="nm">${esc(a.name) || '<span class="soft">ไม่มีชื่อรายการ</span>'}${m ? `<div class="flag">ขาดข้อมูล ${m} ช่อง</div>` : ''}${overLife(a) ? '<div class="flag">เกินอายุการใช้งาน</div>' : ''}<div class="mob soft small">${esc(['ลำดับที่ ' + a.seq, a.dept, a.person].filter(Boolean).join(' · '))}</div></td>
   <td class="s">${chip(a.status)}</td><td class="hm">${esc(a.dept)}</td>${u ? `<td class="hm">${esc(a.person)}</td>` : ''}<td class="hm">${ageText(a.acquired)}</td>${u ? `<td class="n hm">${money(a.price)}</td>` : ''}</tr>`; }).join('')}
  </tbody></table></div>${list.length > vis.length ? `<p><button class="btn" id="more">แสดงเพิ่ม (เหลือ ${list.length - vis.length})</button></p>` : ''}<div id="bulk"></div>`;
  if ($('#more')) $('#more').onclick = () => { S.shown += 200; drawRows(); };
  $$('#rows tbody tr').forEach(tr => tr.onclick = e => {
    if (e.target.matches('input')) { e.target.checked ? S.sel.add(tr.dataset.id) : S.sel.delete(tr.dataset.id); drawBulk(); return; }
    if (!e.target.closest('a,.c')) location.hash = '#/a/' + tr.dataset.id;
  });
  if ($('#all')) { $('#all').checked = list.every(a => S.sel.has(a.id)); $('#all').onclick = e => { list.forEach(a => e.target.checked ? S.sel.add(a.id) : S.sel.delete(a.id)); drawRows(); }; }
  if (u) drawBulk();
}
function drawPrintBtn() { const b = $('#plist'); if (b && !b.disabled) b.textContent = S.sel.size ? `พิมพ์ที่เลือก (${S.sel.size})` : 'พิมพ์รายการ'; }
function drawBulk() {
  const b = $('#bulk'), n = S.sel.size; drawPrintBtn(); if (!n) { b.innerHTML = ''; return; }
  b.innerHTML = `<div class="bulk row"><b>เลือก ${n} รายการ</b>${['statuses', 'depts', 'persons'].map(k => `<select data-b="${LOOK[k][1]}" aria-label="เปลี่ยน${LOOK[k][0]}">${opts(k, '', 'เปลี่ยน' + LOOK[k][0] + '…')}</select>`).join('')}<button class="btn" id="bsave">บันทึก</button><button class="btn" id="bprint">พิมพ์ที่เลือก</button><button class="btn" id="bclr">ยกเลิก</button></div>`;
  $('#bprint').onclick = e => busy(e.target, printList);
  $('#bclr').onclick = () => { S.sel.clear(); drawRows(); };
  $('#bsave').onclick = e => busy(e.target, async () => {
    const patch = {}; $$('[data-b]').forEach(s => { if (s.value) patch[s.dataset.b] = s.value; });
    if (!Object.keys(patch).length) throw new Error('เลือกสิ่งที่จะเปลี่ยนก่อน');
    const ch = await api('bulkUpdate', { ids: [...S.sel], patch }); ch.forEach(put); S.sel.clear(); drawRows(); toast(`ปรับปรุงแล้ว ${ch.length} รายการ`);
  });
}
function put(a) { const i = S.assets.findIndex(x => x.id === a.id); i < 0 ? S.assets.push(a) : S.assets[i] = a; reorder(); }

// ---------- การเรียงลำดับ และเลขที่ซ้ำ ----------
const noKey = n => normNo(n).toUpperCase();
const yearOf = a => +(a.year || fiscal(a.acquired)) || 9999; // ไม่มีปี ไปอยู่ท้าย
const cmpText = (a, b) => { a = String(a || ''); b = String(b || ''); return a === b ? 0 : !a ? 1 : !b ? -1 : a.localeCompare(b, 'th'); };
const CMP = { year: (a, b) => yearOf(a) - yearOf(b), no: (a, b) => cmpNo(noKey(a.no), noKey(b.no)), category: (a, b) => cmpText(a.category, b.category), kind: (a, b) => cmpText(a.kind, b.kind), name: (a, b) => cmpText(a.name, b.name) };
const SORTS = { std: ['year', 'no', 'category', 'kind', 'name'], cat: ['category', 'kind', 'year', 'no', 'name'], no: ['no', 'year', 'category', 'kind', 'name'], name: ['name', 'year', 'no', 'category', 'kind'] };
const SORT_T = { year: 'ปี', no: 'เลขที่', category: 'ประเภท', kind: 'ชนิด', name: 'รายการ' };
const sortText = k => SORTS[k].map(x => SORT_T[x]).join(' → ');
const sortKey = () => SORTS[store.get('sort')] ? store.get('sort') : 'std';
const by = keys => (a, b) => { for (const k of keys) { const c = CMP[k](a, b); if (c) return c; } return 0; };
const sorted = (list, k = sortKey()) => [...list].sort(by(SORTS[k]));
/** ลำดับที่ของทะเบียน = ตำแหน่งตามการเรียงมาตรฐานเสมอ */
function reorder() { S.assets = sorted(S.assets, 'std'); S.assets.forEach((a, i) => { a.seq = i + 1; }); }
function dupGroups(list = S.assets) { const m = new Map(); list.forEach(a => { const k = noKey(a.no); m.has(k) ? m.get(k).push(a) : m.set(k, [a]); }); return [...m.values()].filter(g => g.length > 1); }
const sortHtml = () => `<label class="f" style="margin:10px 0"><span>เรียงตาม</span><select id="srt">${Object.keys(SORTS).map(k => `<option value="${k}" ${k === sortKey() ? 'selected' : ''}>${sortText(k)}</option>`).join('')}</select></label>`;
function bindSort(cb) { $('#srt').onchange = () => { store.set('sort', $('#srt').value); resetLJ(); cb(); }; }
async function exportXlsx() {
  await loadLib('lib/xlsx.full.min.js');
  const rows = filtered().map(a => ({ 'ลำดับที่': a.seq, ...Object.fromEntries(FIELDS.flatMap(([k, l]) => k === 'acquired' ? [[l, thDate(a.acquired)]] : k === 'status' ? [['อายุการใช้งานปัจจุบัน', ageText(a.acquired)], [l, a[k]]] : [[l, a[k]]])) }));
  const wb = XLSX.utils.book_new(), ws = XLSX.utils.json_to_sheet(rows); ws['!cols'] = Object.keys(rows[0] || {}).map(() => ({ wch: 20 }));
  XLSX.utils.book_append_sheet(wb, ws, 'ครุภัณฑ์'); XLSX.writeFile(wb, 'ทะเบียนครุภัณฑ์.xlsx');
}

// ---------- รายละเอียด ----------
function qrSvg(t) { const q = qrcode(0, 'M'); q.addData(t); q.make(); return q.createSvgTag({ cellSize: 4, margin: 8, scalable: true }); }
function barSvg(t, h = 40) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); JsBarcode(s, t, { format: 'CODE128', displayValue: false, margin: 0, marginLeft: 20, marginRight: 20, height: h, width: 2 }); const w = parseFloat(s.getAttribute('width')); s.setAttribute('viewBox', `0 0 ${w} ${h}`); s.setAttribute('preserveAspectRatio', 'none'); s.removeAttribute('width'); s.removeAttribute('height'); s.style.height = ''; return s.outerHTML; }
function vAsset(id) {
  const a = S.assets.find(x => x.id === id);
  if (!a) { page('<div class="card">ไม่พบครุภัณฑ์นี้ <a href="#/list">กลับไปหน้ารายการ</a></div>', 'list'); return; }
  const show = { acquired: thDate(a.acquired), price: a.price === '' ? '' : money(a.price) + ' บาท', life: a.life === '' ? '' : a.life + ' ปี' };
  const u = S.user, shown = FIELDS.filter(([k]) => !['no', 'name', 'status'].includes(k) && (u || a[k] !== undefined));
  page(`<div class="head"><a href="#/list">← รายการครุภัณฑ์</a><div class="row">${u ? `<a class="btn" id="lb1" href="#/labels/print">พิมพ์ป้าย</a><a class="btn pri" href="#/edit/${esc(a.id)}">แก้ไขข้อมูล</a>` : '<a class="btn pri" id="li" href="#/login">เข้าสู่ระบบเพื่อแก้ไข</a>'}</div></div>
  <div class="card plate"><div class="qr">${qrSvg(a.no)}</div><div><div class="mono big">${esc(a.no)}</div>${isTemp(a.no) ? '<p class="note warn" style="margin:6px 0">เลขชั่วคราว รอเลขจริง เมื่อได้เลขจริงแล้วให้กด "แก้ไขข้อมูล" เปลี่ยนเลข แล้วพิมพ์ป้ายใหม่</p>' : ''}<h1>${esc(a.name) || 'ไม่มีชื่อรายการ'}</h1><div style="margin-top:8px">${chip(a.status)} ${overLife(a) ? '<span class="flag">เกินอายุการใช้งาน</span>' : ''}</div></div></div>
  ${u ? `<form class="card row" id="qs"><label class="f" style="flex:1;min-width:200px"><span>เปลี่ยนสภาพปัจจุบัน</span><select name="s">${opts('statuses', a.status, 'เลือกสภาพ')}</select></label><button class="btn pri" style="align-self:end">บันทึกสภาพ</button></form>` : ''}
  <div class="card"><dl>${shown.map(([k, l]) => { const v = show[k] ?? a[k]; return `<div><dt>${l}</dt><dd class="${v === '' && u && k !== 'sourceNo' ? 'miss' : ''}">${v === '' || v == null ? (u && k !== 'sourceNo' ? 'ยังไม่ได้กรอก' : '–') : esc(v)}</dd></div>` + (k === 'life' ? `<div><dt>อายุการใช้งานปัจจุบัน</dt><dd>${ageText(a.acquired) || '–'}</dd></div>` : ''); }).join('')}</dl></div>
  ${u ? `<div class="card"><h2>ประวัติ</h2><ul class="log" id="hist"><li class="soft">กำลังโหลด…</li></ul></div>` : ''}
  <button class="btn bad" id="del" ${u ? '' : 'hidden'}>ลบครุภัณฑ์นี้</button>`, 'list');
  if (!u) { $('#li').onclick = () => store.set('next', location.hash); return; }
  $('#lb1').onclick = () => { LJ.ids = new Set([a.id]); LJ.nums = ''; resetLJ(); };
  $('#qs').onsubmit = ev => { ev.preventDefault(); const s = ev.target.s.value; busy($('button', ev.target), async () => { if (!s) throw new Error('กรุณาเลือกสภาพ'); put(await api('saveAsset', { id: a.id, updatedAt: a.updatedAt, asset: { status: s } })); toast('เปลี่ยนสภาพเป็น "' + s + '" แล้ว'); vAsset(id); }); };
  if ($('#del')) $('#del').onclick = e => { if (confirm(`ลบ ${a.no} ออกจากระบบถาวร?\nหากเลิกใช้งานแล้ว ควรเปลี่ยนสภาพเป็น "จำหน่าย" แทนการลบ`)) busy(e.target, async () => { await api('deleteAsset', { id: a.id }); S.assets = S.assets.filter(x => x.id !== a.id); reorder(); S.sel.delete(a.id); LJ.ids.delete(a.id); saveLJ(); toast('ลบแล้ว'); location.hash = '#/list'; }); };
  api('history', { id }).then(h => { if ($('#hist')) $('#hist').innerHTML = h.map(l => `<li><b>${esc(l.action)}</b> <span class="soft small">${thTime(l.at)} · ${esc(l.by)}</span><br>${esc(l.detail).split(' | ').join('<br>')}</li>`).join('') || '<li class="soft">ยังไม่มีประวัติ</li>'; }).catch(e => { if ($('#hist')) $('#hist').innerHTML = `<li>${esc(e.message)}</li>`; });
}

// ---------- เพิ่ม / แก้ไข ----------
function vForm(id) {
  const a = id ? S.assets.find(x => x.id === id) : {};
  if (!a) { location.hash = '#/list'; return; }
  const inp = (k, t = 'text', x = '') => `<label class="f"><span>${LABEL[k]}</span><input name="${k}" type="${t}" value="${esc(a[k])}" ${x}><small id="h-${k}"></small></label>`;
  const sel = (kind, k) => `<label class="f"><span>${LABEL[k]}</span><select name="${k}">${opts(kind, a[k], 'เลือก' + LOOK[kind][0])}</select><small id="h-${k}"></small></label>`;
  page(`<div class="head"><h1>${id ? 'แก้ไขครุภัณฑ์' : 'เพิ่มครุภัณฑ์'}</h1></div><form id="af">
  <div class="card grid"><h2 class="wide">ตัวครุภัณฑ์</h2>${inp('no', 'text', 'required inputmode="text" autocomplete="off" placeholder="7440-501-0012"')}${inp('name', 'text', 'required')}${sel('categories', 'category')}${sel('kinds', 'kind')}</div>
  <div class="card grid"><h2 class="wide">การได้มา</h2>${inp('acquired', 'date')}${sel('years', 'year')}${inp('price', 'number', 'min="0" step="0.01" inputmode="decimal"')}${sel('sources', 'source')}${inp('sourceNo')}</div>
  <div class="card grid"><h2 class="wide">การใช้งาน</h2>${sel('statuses', 'status')}${sel('depts', 'dept')}${sel('persons', 'person')}${inp('life', 'number', 'min="0" step="1" inputmode="numeric"')}</div>
  <div class="row"><button class="btn pri">บันทึก</button>${id ? '' : '<button class="btn" value="more">บันทึกแล้วเพิ่มรายการต่อไป</button>'}<a class="btn" href="#/${id ? 'a/' + esc(id) : 'list'}">ยกเลิก</a></div></form>`, id ? 'list' : 'new');
  const f = $('#af').elements;
  const kinds = () => { const c = f.category.value, v = f.kind.value; f.kind.innerHTML = '<option value="">เลือกชนิดครุภัณฑ์</option>' + S.lookups.kinds.filter(k => !c || k.parent === c || k.name === v).map(k => `<option ${k.name === v ? 'selected' : ''}>${esc(k.name)}</option>`).join(''); };
  f.category.onchange = () => { const k = S.lookups.kinds.find(x => x.name === f.kind.value); if (k && k.parent && k.parent !== f.category.value) f.kind.value = ''; kinds(); };
  f.kind.onchange = () => { const k = S.lookups.kinds.find(x => x.name === f.kind.value); if (!k) return; if (k.parent) { f.category.value = k.parent; kinds(); } if (k.extra && !f.life.value) f.life.value = k.extra; };
  const date = () => { let v = f.acquired.value; if (+v.slice(0, 4) > 2400) f.acquired.value = v = isoDate(+v.slice(0, 4), +v.slice(5, 7), +v.slice(8)); $('#h-acquired').textContent = v ? `${thDate(v)} · ใช้งานมาแล้ว ${ageText(v)}` : ''; };
  f.acquired.onchange = () => { date(); const y = fiscal(f.acquired.value); if (y && S.lookups.years.some(x => x.name === y)) f.year.value = y; else if (y && !f.year.value) $('#h-year').textContent = `วันที่นี้อยู่ในปีงบประมาณ ${y} ซึ่งยังไม่มีในหน้าตั้งค่า`; };
  f.no.oninput = () => { const n = normNo(f.no.value), d = S.assets.find(x => x.no === n && x.id !== id); $('#h-no').textContent = d ? 'เลขนี้มีอยู่แล้ว: ' + d.name : id && n !== a.no ? 'เปลี่ยนเลขแล้วต้องพิมพ์ป้ายใหม่' : ''; };
  kinds(); date();
  $('#af').onsubmit = ev => {
    ev.preventDefault(); const btn = ev.submitter || $('#af .pri'), more = btn.value === 'more';
    busy(btn, async () => {
      const asset = Object.fromEntries(FIELDS.map(([k]) => [k, f[k].value])); asset.no = normNo(asset.no);
      const r = await api('saveAsset', { id, updatedAt: id ? a.updatedAt : undefined, asset }); put(r); toast('บันทึก ' + r.no + ' แล้ว');
      if (more) { f.no.value = ''; f.sourceNo.value = ''; f.no.focus(); scrollTo(0, 0); } else location.hash = '#/a/' + r.id;
    });
  };
}

// ---------- สแกน ----------
async function vScan() {
  page(`<div class="head"><h1>สแกนครุภัณฑ์</h1></div><div id="cam"></div><p id="cmsg" class="soft" style="text-align:center">กำลังเปิดกล้อง…</p>
  <form class="card row" id="sf"><label class="f" style="flex:1;min-width:200px"><span>หรือพิมพ์เลขที่ครุภัณฑ์</span><input name="n" autocomplete="off" placeholder="7440-501-0012"></label><button class="btn pri" style="align-self:end">ค้นหา</button></form>`, 'scan');
  const open = async (raw, bad) => {
    const n = normNo(raw); if (!n) return false;
    let a = S.assets.find(x => x.no === n);
    if (!a) { $('#cmsg').textContent = 'กำลังค้นหา ' + n; await load(); a = S.assets.find(x => x.no === n); }
    if (a) { if (navigator.vibrate) navigator.vibrate(80); location.hash = '#/a/' + a.id; return true; }
    bad(n); return false;
  };
  $('#sf').onsubmit = ev => { ev.preventDefault(); const n = normNo(ev.target.n.value); busy($('button', ev.target), () => open(n, () => { throw new Error('ไม่พบเลขที่ ' + n + ' ในระบบ'); })); };
  let stream, alive = true, last = '';
  leave = async () => { alive = false; if (stream) stream.getTracks().forEach(t => t.stop()); };
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if (!alive) { stream.getTracks().forEach(t => t.stop()); return; }
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.srcObject = stream;
    $('#cam').append(v); await v.play();
    await loadLib('lib/zxing-reader.js');
    ZXingWASM.prepareZXingModule({ overrides: { locateFile: f => 'lib/' + f } });
    const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
    $('#cmsg').textContent = 'วางบาร์โค้ดหรือ QR ให้อยู่ในภาพ ห่างประมาณหนึ่งฝ่ามือ';
    while (alive) {
      if (v.videoWidth) {
        // ใช้ภาพเต็มความละเอียด เพื่อให้อ่านบาร์โค้ดเส้นถี่ได้
        cv.width = v.videoWidth; cv.height = v.videoHeight; cx.drawImage(v, 0, 0);
        const r = await ZXingWASM.readBarcodes(cx.getImageData(0, 0, cv.width, cv.height), { formats: ['QRCode', 'Code128', 'Code39'], tryHarder: true, maxNumberOfSymbols: 1 });
        if (!alive) return;
        const txt = r[0] && r[0].text;
        if (txt && txt !== last) {
          last = txt;
          try { if (await open(txt, n => { if ($('#cmsg')) $('#cmsg').textContent = `ไม่พบเลขที่ ${n} ในระบบ ลองสแกนชิ้นอื่น`; })) return; } catch (e) { last = ''; toast(e.message, true); }
        }
      }
      await new Promise(ok => setTimeout(ok, 120));
    }
  } catch (e) {
    if (!alive || !$('#cam')) return;
    if (stream) stream.getTracks().forEach(t => t.stop());
    $('#cam').hidden = true;
    $('#cmsg').textContent = (stream ? 'เปิดตัวอ่านรหัสไม่สำเร็จ กรุณาลองใหม่' : 'เปิดกล้องไม่ได้ กรุณาอนุญาตให้เว็บนี้ใช้กล้องในการตั้งค่าเบราว์เซอร์') + ' หรือพิมพ์เลขด้านล่าง';
  }
}

// ---------- พิมพ์ป้าย ----------
const SIZES = {
  a24: { n: 'A4 24 ดวง (70 × 37 มม.)', w: 70, h: 37, c: 3, r: 8, pw: 210, ph: 297, x: 0, y: .5, gx: 0, gy: 0 },
  a21: { n: 'A4 21 ดวง (63.5 × 38.1 มม.)', w: 63.5, h: 38.1, c: 3, r: 7, pw: 210, ph: 297, x: 7.25, y: 15.15, gx: 2.5, gy: 0 },
  a44: { n: 'A4 44 ดวง (48.5 × 25.4 มม.)', w: 48.5, h: 25.4, c: 4, r: 11, pw: 210, ph: 297, x: 8, y: 8.8, gx: 0, gy: 0 },
  r50: { n: 'เครื่องพิมพ์สติกเกอร์ 50 × 30 มม.', w: 50, h: 30, c: 1, r: 1, pw: 50, ph: 30, x: 0, y: 0, gx: 0, gy: 0 },
  r70: { n: 'เครื่องพิมพ์สติกเกอร์ 70 × 40 มม.', w: 70, h: 40, c: 1, r: 1, pw: 70, ph: 40, x: 0, y: 0, gx: 0, gy: 0 },
};
// งานพิมพ์ป้าย: แยกจากการติ๊กในหน้ารายการ และจำไว้ในเครื่อง เผื่อไฟดับระหว่างพิมพ์
const LJ = (() => {
  let o = {}; try { o = JSON.parse(store.get('labeljob') || '{}') || {}; } catch { /* เริ่มงานใหม่ */ }
  return { ids: new Set(Array.isArray(o.ids) ? o.ids : []), nums: String(o.nums || ''), start: String(o.start || '1'), slot: +o.slot || 1, filter: { status: '*' }, q: '', shown: 100, only: false, page: 0 };
})();
const saveLJ = () => store.set('labeljob', JSON.stringify({ ids: [...LJ.ids], nums: LJ.nums, start: LJ.start, slot: LJ.slot }));
const resetLJ = () => { LJ.start = '1'; LJ.slot = 1; LJ.page = 0; saveLJ(); };

const segs = n => String(n).split(/[-/.]/);
function cmpNo(a, b) {
  const x = segs(a), y = segs(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] === undefined) return -1; if (y[i] === undefined) return 1;
    const c = /^\d+$/.test(x[i]) && /^\d+$/.test(y[i]) ? x[i] - y[i] : x[i] < y[i] ? -1 : x[i] > y[i] ? 1 : 0;
    if (c) return c;
  }
  return 0;
}
/** อ่านช่องเลขครุภัณฑ์: คั่นด้วยคอมมา และใช้ "ถึง" สำหรับช่วง */
function parseNums(text) {
  const by = new Map(S.assets.map(a => [a.no, a])), found = [], bad = [];
  const range = (from, to) => {
    let a = normNo(from), b = normNo(to);
    if (!a || !b) return false;
    const sa = segs(a), sb = segs(b);
    if (sb.length < sa.length) b = a.split('-').slice(0, Math.max(0, a.split('-').length - b.split('-').length)).concat(b).join('-'); // พิมพ์เฉพาะท้ายเลข เช่น 0050
    if (cmpNo(a, b) > 0) [a, b] = [b, a];
    const hit = S.assets.filter(x => cmpNo(x.no, a) >= 0 && cmpNo(x.no, b) <= 0).sort((x, y) => cmpNo(x.no, y.no));
    found.push(...hit); return hit.length > 0;
  };
  String(text).split(/[,\n;，、]+/).map(t => t.trim()).filter(Boolean).forEach(t => {
    const m = /^(.+?)(?:\s*(?:ถึง|~|:|\.{2,}|…)\s*|\s+[-\u2010-\u2015]\s+)(.+)$/.exec(t);
    if (m) { if (!range(m[1], m[2])) bad.push(t); return; }
    const n = normNo(t);
    if (by.has(n)) { found.push(by.get(n)); return; }
    const p = n.split('-'); // เผื่อพิมพ์ช่วงติดกัน เช่น 7440-501-0001-7440-501-0050
    if (p.length >= 4 && p.length % 2 === 0 && range(p.slice(0, p.length / 2).join('-'), p.slice(p.length / 2).join('-'))) return;
    bad.push(t);
  });
  return { found, bad };
}
function labelJob() {
  const ticked = S.assets.filter(a => LJ.ids.has(a.id)), { found, bad } = parseNums(LJ.nums);
  const list = sorted([...new Set([...ticked, ...found])]);
  const s = LJ.start.trim(); let start = 0, err = '';
  if (s && list.length) {
    const i = list.findIndex(a => a.no === normNo(s));
    if (i >= 0) start = i;
    else if (/^\d+$/.test(arab(s)) && +arab(s) >= 1 && +arab(s) <= list.length) start = +arab(s) - 1;
    else err = `"${s}" ไม่อยู่ในรายการที่จะพิมพ์ ใส่ลำดับ 1–${list.length} หรือเลขครุภัณฑ์ที่อยู่ในรายการ`;
  }
  return { list, ticked: ticked.length, typed: new Set(found).size, bad, start, err };
}
function vLabels(tab) {
  const pick = tab !== 'print', n = labelJob().list.length;
  page(`<div class="head"><h1>พิมพ์ป้ายครุภัณฑ์</h1></div><div class="tabs"><a href="#/labels" class="${pick ? 'on' : ''}">1. เลือกรายการ <b id="lcount">${LJ.ids.size}</b></a><a href="#/labels/print" class="${pick ? '' : 'on'}">2. ตัวอย่างและพิมพ์ <b id="jcount">${n}</b></a></div><div id="lb"></div>`, 'labels');
  pick ? lPick() : lPrint();
}
function lPick() {
  const f = LJ.filter;
  $('#lb').innerHTML = `<p class="soft">กรองแล้วติ๊กเลือก จากนั้นกรองใหม่และติ๊กเพิ่มได้เรื่อยๆ รายการที่ติ๊กไว้จะไม่หาย</p>
  <input id="q" type="search" aria-label="ค้นหา" placeholder="ค้นหาเลขที่ ชื่อรายการ ผู้รับผิดชอบ หรือสถานที่" value="${esc(LJ.q)}">
  <label class="f" style="margin-top:10px"><span>สภาพปัจจุบัน</span><select data-f="status"><option value="*">ทั้งหมด</option>${S.lookups.statuses.map(s => `<option ${s.name === f.status ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>${filterHtml(f)}${sortHtml()}
  <label class="check"><input type="checkbox" id="only" ${LJ.only ? 'checked' : ''}>แสดงเฉพาะรายการที่ติ๊กไว้แล้ว</label><div id="lrows"></div>`;
  $('#q').oninput = e => { LJ.q = e.target.value; LJ.shown = 100; rows(); };
  $('#only').onchange = e => { LJ.only = e.target.checked; LJ.shown = 100; rows(); };
  const bar = () => {
    $('#lcount').textContent = LJ.ids.size; $('#jcount').textContent = labelJob().list.length;
    $('#lbar').innerHTML = LJ.ids.size ? `<div class="bulk row"><b>ติ๊กไว้ ${LJ.ids.size.toLocaleString()} รายการ</b><a class="btn" href="#/labels/print">ดูตัวอย่างและพิมพ์</a><button class="btn" id="lclr">ล้างที่ติ๊กไว้</button></div>` : '';
    if ($('#lclr')) $('#lclr').onclick = () => { LJ.ids.clear(); resetLJ(); rows(); };
  };
  const rows = () => {
    const list = filtered(false, f, LJ.q).filter(a => !LJ.only || LJ.ids.has(a.id)), vis = list.slice(0, LJ.shown), on = list.filter(a => LJ.ids.has(a.id)).length;
    $('#lrows').innerHTML = (list.length ? `<label class="check"><input type="checkbox" id="lall" ${on === list.length ? 'checked' : ''}>ติ๊กทั้งหมดตามตัวกรองนี้ (${list.length.toLocaleString()} รายการ)</label>
    <div class="tbl list"><table><thead><tr><th></th><th class="n">ลำดับที่</th><th>เลขที่ครุภัณฑ์</th><th>รายการ</th><th>สภาพ</th><th>ประจำอยู่ที่</th></tr></thead><tbody>${vis.map(a => `<tr data-id="${esc(a.id)}"><td class="c"><input type="checkbox" aria-label="เลือก ${esc(a.no)}" ${LJ.ids.has(a.id) ? 'checked' : ''}></td><td class="n hm">${esc(a.seq)}</td><td class="no mono">${esc(a.no)}</td><td class="nm">${esc(a.name)}<div class="mob soft small">ลำดับที่ ${esc(a.seq)}${a.dept ? ' · ' + esc(a.dept) : ''}</div></td><td class="s">${chip(a.status)}</td><td class="hm">${esc(a.dept)}</td></tr>`).join('')}</tbody></table></div>
    ${list.length > vis.length ? `<p><button class="btn" id="more">แสดงเพิ่ม (เหลือ ${list.length - vis.length})</button></p>` : ''}` : '<div class="card soft">ไม่พบรายการตามเงื่อนไขนี้</div>') + '<div id="lbar"></div>';
    bar();
    if (!list.length) return;
    const all = $('#lall'); all.indeterminate = on > 0 && on < list.length;
    all.onchange = () => { list.forEach(a => all.checked ? LJ.ids.add(a.id) : LJ.ids.delete(a.id)); resetLJ(); rows(); };
    if ($('#more')) $('#more').onclick = () => { LJ.shown += 200; rows(); };
    $$('#lrows tbody tr').forEach(tr => tr.onclick = e => {
      const c = $('input', tr); if (e.target !== c) c.checked = !c.checked;
      c.checked ? LJ.ids.add(tr.dataset.id) : LJ.ids.delete(tr.dataset.id); resetLJ(); bar();
      const k = list.filter(a => LJ.ids.has(a.id)).length; all.checked = k === list.length; all.indeterminate = k > 0 && k < list.length;
    });
  };
  bindSort(() => { LJ.shown = 100; rows(); });
  bindFilter(f, () => { LJ.shown = 100; rows(); }, () => { LJ.shown = 100; lPick(); });
  rows();
}
function labelHtml(a, s, t, p) {
  const fs = s.h < 30 ? 2.3 : 2.9, q = t === 'bar' ? 0 : t === 'both' ? Math.min(s.h * .5, s.w * .3) : Math.min(s.h - 6, s.w * .4);
  const txt = `<div class="o" style="font-size:${fs * .9}mm">${esc(S.orgName)}</div><div class="i" style="font-size:${fs}mm">${esc(a.name)}</div>`;
  const code = `<div class="c" style="font-size:${fs * 1.2}mm">${esc(a.no)}</div>`, bar = t === 'qr' ? '' : `<div class="b">${barSvg(a.no).replace('<svg', `<svg style="height:${s.h * .28}mm"`)}</div>`;
  const pos = `left:${s.x + (p % s.c) * (s.w + s.gx)}mm;top:${s.y + Math.floor(p / s.c) * (s.h + s.gy)}mm;width:${s.w}mm;height:${s.h}mm`;
  const qr = `<div class="q" style="width:${q}mm;height:${q}mm">${q ? qrSvg(a.no) : ''}</div>`;
  return t === 'qr' ? `<div class="lab" style="${pos}">${qr}<div class="t">${txt}${code}</div></div>`
    : t === 'bar' ? `<div class="lab" style="${pos}"><div class="t">${txt}${bar}<div style="text-align:center">${code}</div></div></div>`
      : `<div class="lab" style="${pos};flex-direction:column;align-items:stretch;justify-content:center;gap:.6mm"><div style="display:flex;gap:2mm;align-items:center;min-height:0">${qr}<div class="t">${txt}${code}</div></div>${bar}</div>`;
}
function lPrint() {
  $('#lb').innerHTML = `<div class="card"><label class="f"><span>ใส่เลขที่ครุภัณฑ์ที่ต้องการพิมพ์ (ไม่บังคับ ถ้าติ๊กเลือกไว้แล้ว)</span>
  <textarea id="ln" rows="2" autocomplete="off" placeholder="7440-501-0001 ถึง 7440-501-0050, 7440-501-0075, 7440-501-0080">${esc(LJ.nums)}</textarea>
  <small>หลายรายการคั่นด้วยคอมมา ( , ) ช่วงเลขใช้คำว่า "ถึง"</small></label><div id="lsum" style="margin-top:10px"></div></div>
  <div class="card grid"><label class="f"><span>รหัสบนป้าย</span><select id="lt"><option value="qr">QR</option><option value="bar">บาร์โค้ด</option><option value="both">QR และบาร์โค้ด</option></select></label>
  <label class="f"><span>ขนาดกระดาษ</span><select id="ls">${Object.entries(SIZES).map(([k, s]) => `<option value="${k}">${s.n}</option>`).join('')}</select></label>
  <label class="f"><span>เริ่มพิมพ์จากรายการที่</span><input id="lst" autocomplete="off" value="${esc(LJ.start)}"><small>พิมพ์ไม่ครบ เช่น ไฟดับ ให้ใส่ลำดับหรือเลขครุภัณฑ์ของดวงแรกที่ยังไม่ได้พิมพ์</small></label>
  <label class="f" id="lob"><span>แผ่นแรก เริ่มที่ช่องที่</span><input id="lo" type="number" min="1" value="${LJ.slot}"><small>ใช้กับแผ่นที่แกะสติกเกอร์ไปแล้วบางส่วน</small></label></div>
  <div id="lerr"></div><div class="row" style="margin-bottom:14px"><button class="btn pri" id="go"></button><span class="soft small">ตอนพิมพ์ ตั้งมาตราส่วน 100% และระยะขอบ "ไม่มี"</span></div>
  <div class="row" style="justify-content:space-between;margin-bottom:8px"><h2 style="margin:0" id="pt"></h2><div class="row"><button class="btn" id="pp">แผ่นก่อน</button><button class="btn" id="pn">แผ่นถัดไป</button></div></div>
  <div class="pages" id="pv"></div><details class="card" id="ld"><summary><b>รายการที่จะพิมพ์ทั้งหมด</b></summary><div id="ll"></div></details>`;
  ['lt', 'ls'].forEach(k => { const v = store.get(k); if (v && [...$('#' + k).options].some(o => o.value === v)) $('#' + k).value = v; });
  let J, G;
  const sheet = p => { // แผ่นที่ p (เริ่มจาก 0)
    const out = []; for (let k = 0; k < G.per; k++) { const i = p * G.per - G.off + k; if (i >= 0 && i < G.n) out.push(labelHtml(J.list[J.start + i], G.s, G.t, k)); }
    return `<div class="page" style="width:${G.s.pw}mm;height:${G.s.ph}mm">${out.join('')}</div>`;
  };
  const draw = () => {
    J = labelJob(); const s = SIZES[$('#ls').value], per = s.c * s.r, n = J.err ? 0 : J.list.length - J.start, off = Math.min(per, Math.max(1, LJ.slot)) - 1;
    G = { s, t: $('#lt').value, per, off, n, pages: n ? Math.ceil((off + n) / per) : 0 };
    store.set('lt', G.t); store.set('ls', $('#ls').value);
    LJ.page = Math.max(0, Math.min(LJ.page, G.pages - 1));
    $('#jcount').textContent = J.list.length; $('#lob').hidden = per === 1;
    const tmp = labelJob().list.filter(a => isTemp(a.no)).length;
    $('#lsum').innerHTML = (tmp ? `<p class="note warn" style="margin:0 0 8px">มีเลขชั่วคราว ${tmp} รายการ ป้ายนี้ต้องพิมพ์ใหม่เมื่อได้เลขจริง</p>` : '') + `<div class="soft small">พิมพ์เรียงตาม ${sortText(sortKey())} (เปลี่ยนได้ที่แท็บเลือกรายการ)</div>ติ๊กเลือกไว้ <b>${J.ticked}</b> · จากเลขที่ใส่ <b>${J.typed}</b> · รวมไม่ซ้ำ <b>${J.list.length}</b> รายการ ${J.ticked ? '<button type="button" class="btn" id="lx">ล้างที่ติ๊กไว้</button>' : ''}${J.bad.length ? `<p class="note bad" style="margin:10px 0 0">ไม่พบในระบบ: ${esc(J.bad.join(', '))}</p>` : ''}`;
    if ($('#lx')) $('#lx').onclick = () => { LJ.ids.clear(); again(); };
    $('#lerr').innerHTML = J.err ? `<p class="note bad">${esc(J.err)}</p>` : n && J.start ? `<p class="note warn">ข้าม ${J.start} รายการแรก เริ่มพิมพ์ที่รายการที่ ${J.start + 1}: <span class="mono">${esc(J.list[J.start].no)}</span></p>` : '';
    $('#go').disabled = !n; $('#go').textContent = n ? `พิมพ์ ${n.toLocaleString()} ดวง (${G.pages.toLocaleString()} แผ่น)` : 'พิมพ์';
    const a = Math.max(0, LJ.page * per - off), b = Math.min(n, (LJ.page + 1) * per - off);
    $('#pt').textContent = n ? `${LJ.page ? 'ตัวอย่างแผ่นที่ ' + (LJ.page + 1) : 'ตัวอย่างหน้าแรก'} จาก ${G.pages} · รายการที่ ${J.start + a + 1}–${J.start + b}` : 'ตัวอย่างหน้าแรก';
    $('#pp').disabled = LJ.page < 1; $('#pn').disabled = LJ.page >= G.pages - 1;
    $('#pv').innerHTML = n ? sheet(LJ.page) : J.err ? '' : '<div class="card soft">ยังไม่มีรายการที่จะพิมพ์ <a href="#/labels">ติ๊กเลือกรายการ</a> หรือใส่เลขที่ครุภัณฑ์ด้านบน</div>';
    $('#ld').hidden = !J.list.length; if ($('#ld').open) names();
  };
  const names = () => {
    $('#ll').innerHTML = `<p class="soft small">หาดวงแรกที่ยังไม่ได้พิมพ์ แล้วกด "เริ่มจากรายการนี้"</p><div class="tbl" style="max-height:420px;overflow:auto"><table><thead><tr><th class="n">รายการที่</th><th>เลขที่ครุภัณฑ์</th><th>รายการ</th><th></th></tr></thead><tbody>${J.list.map((a, i) => `<tr ${i < J.start ? 'style="opacity:.5"' : ''}><td class="n">${i + 1}</td><td class="no mono">${esc(a.no)}</td><td>${esc(a.name)}</td><td class="n"><button class="btn" data-from="${i + 1}">เริ่มจากรายการนี้</button></td></tr>`).join('')}</tbody></table></div>`;
    $$('[data-from]').forEach(b => b.onclick = () => { $('#lst').value = LJ.start = b.dataset.from; LJ.page = 0; saveLJ(); draw(); $('#lst').scrollIntoView({ block: 'center' }); });
  };
  const again = () => { resetLJ(); $('#lst').value = LJ.start; $('#lo').value = LJ.slot; draw(); };
  let wait;
  $('#ln').oninput = e => { LJ.nums = e.target.value; clearTimeout(wait); wait = setTimeout(() => { if ($('#ln')) again(); }, 250); };
  $('#lst').oninput = e => { LJ.start = e.target.value; LJ.page = 0; saveLJ(); draw(); };
  $('#lo').oninput = e => { LJ.slot = Math.max(1, +e.target.value || 1); LJ.page = 0; saveLJ(); draw(); };
  ['lt', 'ls'].forEach(k => $('#' + k).onchange = () => { LJ.page = 0; draw(); });
  $('#pp').onclick = () => { LJ.page--; draw(); }; $('#pn').onclick = () => { LJ.page++; draw(); };
  $('#ld').ontoggle = () => { if ($('#ld').open) names(); };
  $('#go').onclick = e => busy(e.target, async () => {
    draw(); if (!G.n) return;
    await doPrint(`@page{size:${G.s.pw}mm ${G.s.ph}mm;margin:0}`, Array.from({ length: G.pages }, (_, p) => sheet(p)).join(''));
  });
  draw();
}
async function doPrint(css, html) {
  $('#print').innerHTML = `<style>${css}</style>${html}`; await document.fonts.ready;
  await new Promise(ok => setTimeout(ok, 50)); print();
}

// ---------- พิมพ์หน้ารายการ ----------
const PCOLS = [['seq', 'ลำดับที่', 'n'], ...FIELDS.flatMap(([k, l]) => { const c = [k, l, k === 'price' || k === 'life' ? 'n' : ['acquired', 'no', 'year'].includes(k) ? 'w' : '']; return k === 'status' ? [['age', 'อายุการใช้งานปัจจุบัน', 'w'], c] : [c]; })];
const PDEF = ['seq', 'acquired', 'no', 'name', 'category', 'price', 'source', 'dept', 'life', 'age', 'status', 'person'];
function printList() {
  const all = filtered(), picked = sorted(S.assets.filter(a => S.sel.has(a.id)));
  if (!all.length && !picked.length) throw new Error('ไม่มีรายการให้พิมพ์');
  let o = {}; try { o = JSON.parse(store.get('plist') || '{}') || {}; } catch { /* ใช้ค่าเริ่มต้น */ }
  const cols = new Set(Array.isArray(o.cols) && o.cols.length ? o.cols : PDEF), sys = fmtOf(S.dateFmt), era = ['b', 'c'].includes(o.era) ? o.era : sys.p.includes('c') ? 'c' : 'b', st = ['short', 'full', 'num'].includes(o.st) ? o.st : sys.st;
  const own = S.committees || [], sets = [...own.map(c => [c.id, `${c.name} (${c.members.length} คน)`]), ['blank', 'ช่องว่าง 3 คน (เขียนชื่อเอง)'], ['none', 'ไม่มีช่องลงชื่อ']], set = sets.some(x => x[0] === o.set) ? o.set : sets[0][0];
  const d = document.createElement('dialog'), pickOpt = (v, list) => list.map(([k, t]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${t}</option>`).join('');
  d.style.cssText = 'border:0;border-radius:12px;padding:22px;width:min(94vw,720px);max-height:92vh;overflow:auto;color:var(--ink)';
  d.innerHTML = `<form id="pf2"><h2>พิมพ์รายการครุภัณฑ์</h2>
  <label class="f"><span>รายการที่จะพิมพ์</span><select name="scope">${picked.length ? `<option value="sel">เฉพาะที่ติ๊กเลือก (${picked.length.toLocaleString()} รายการ)</option>` : ''}${all.length ? `<option value="all">ทั้งหมดตามตัวกรอง (${all.length.toLocaleString()} รายการ)</option>` : ''}</select></label>
  <fieldset style="border:1px solid var(--line);border-radius:8px;margin:14px 0;padding:10px 14px"><legend><b>คอลัมน์ที่จะพิมพ์</b></legend><div class="row"><button type="button" class="btn" data-all="1">เลือกทุกคอลัมน์</button><button type="button" class="btn" data-all="0">ไม่เลือกเลย</button><span class="soft small" id="pcn"></span></div>
  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));column-gap:12px">${PCOLS.map(([k, l]) => `<label class="check"><input type="checkbox" name="col" value="${k}" ${cols.has(k) ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>
  <div class="filters" style="margin:0"><label class="f"><span>ปีที่พิมพ์</span><select name="era">${pickOpt(era, [['b', 'พ.ศ.'], ['c', 'ค.ศ.']])}</select></label>
  <label class="f"><span>แบบของเดือน</span><select name="st">${pickOpt(st, [['short', 'ม.ค.'], ['full', 'มกราคม'], ['num', '01 (ตัวเลข)']])}</select></label>
  <label class="f"><span>แนวกระดาษ A4</span><select name="dir">${pickOpt(o.dir || 'landscape', [['landscape', 'แนวนอน'], ['portrait', 'แนวตั้ง']])}</select></label></div>
  <fieldset style="border:1px solid var(--line);border-radius:8px;margin:14px 0;padding:10px 14px"><legend><b>ช่องลงชื่อและหัวกระดาษ</b></legend><div class="filters" style="margin:0">
  <label class="f"><span>กรรมการลงชื่อ</span><select name="set">${sets.map(([k, t]) => `<option value="${esc(k)}" ${k === set ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
  <label class="f"><span>ตำแหน่งช่องลงชื่อ</span><select name="spos">${pickOpt(o.spos === 'all' ? 'all' : 'last', [['last', 'เฉพาะแผ่นสุดท้าย'], ['all', 'ท้ายทุกแผ่น']])}</select></label></div>
  <label class="check"><input type="checkbox" name="hall" ${o.hall ? 'checked' : ''}>พิมพ์หัวกระดาษทุกแผ่น (ไม่เลือก = เฉพาะแผ่นแรก)</label><a href="#/settings/committee" id="pset">เพิ่มหรือแก้ไขชุดกรรมการ</a></fieldset>
  <p class="soft small" id="pex"></p><div class="row" style="justify-content:flex-end"><button type="button" class="btn" id="pno">ยกเลิก</button><button class="btn pri">พิมพ์</button></div></form>`;
  document.body.append(d); d.onclose = () => d.remove(); d.showModal();
  const f = $('#pf2').elements, fmt = () => sys.p.replace(/[bc]/, f.era.value) + '|' + f.st.value, chosen = () => $$('[name=col]:checked', d).map(x => x.value);
  const show = () => { const n = chosen().length; $('#pcn').textContent = `เลือก ${n} คอลัมน์`; $('#pex').textContent = `ตัวอย่าง: วันที่ได้มา ${thDate('2023-01-31', fmt())} · ปีงบประมาณ ${f.era.value === 'b' ? 2566 : 2023}` + (n > 8 && f.dir.value === 'portrait' ? ' · เลือกหลายคอลัมน์ แนะนำแนวนอน' : ''); f.spos.disabled = f.set.value === 'none'; $('.pri', d).disabled = !n; };
  $$('[data-all]', d).forEach(b => b.onclick = () => { $$('[name=col]', d).forEach(x => { x.checked = b.dataset.all === '1'; }); show(); });
  $('#pf2').onchange = show; show(); $('#pno').onclick = () => d.close(); $('#pset').onclick = () => d.close();
  $('#pf2').onsubmit = ev => {
    ev.preventDefault(); const p = { cols: chosen(), era: f.era.value, st: f.st.value, dir: f.dir.value, set: f.set.value, spos: f.spos.value, hall: f.hall.checked }, members = p.set === 'none' ? null : p.set === 'blank' ? BLANK : own.find(c => c.id === p.set).members, sel = f.scope.value === 'sel', ft = fmt();
    store.set('plist', JSON.stringify(p)); d.close(); printTable(sel ? picked : all, p, ft, sel, members).catch(e => toast(e.message, true));
  };
}
/** แบ่งหน้าเอง: วัดความสูงจริงของทุกแถว แล้วจัดหัวกระดาษ ตาราง และช่องลงชื่อลงแต่ละแผ่น */
async function printTable(list, p, fmt, sel, members) {
  const ce = p.era === 'c', f = S.filter, cols = PCOLS.filter(c => p.cols.includes(c[0])), n = cols.length;
  const val = (a, k) => k === 'acquired' ? thDate(a.acquired, fmt) : k === 'age' ? ageText(a.acquired) : k === 'price' ? money(a.price) : k === 'year' && ce && /^\d{4}$/.test(a.year) ? String(a.year - 543) : a[k];
  const desc = describe(f, fmt).map(x => ce && x[0][0] === 'year' ? `ปีงบประมาณ: ${f.year - 543}` : x[1]);
  const cond = sel ? ['เฉพาะรายการที่เลือก'] : [f.status === '*' ? '' : `สภาพ: ${f.status || 'ไม่ระบุ'}`, ...desc, S.q && `ค้นหา "${S.q}"`].filter(Boolean);
  const now = new Date(), z = x => String(x).padStart(2, '0'), today = thDate(`${now.getFullYear()}-${z(now.getMonth() + 1)}-${z(now.getDate())}`, fmt) + ` ${z(now.getHours())}:${z(now.getMinutes())} น.`;
  const port = p.dir === 'portrait', W = port ? 210 : 297, H = port ? 297 : 210, X = 8, TOP = 9, BOT = 12, mm = 96 / 25.4;
  const size = port ? (n > 9 ? 6.5 : n > 6 ? 7.5 : 9) : n > 13 ? 7 : n > 10 ? 8 : n > 7 ? 9 : 10, ip = cols.findIndex(c => c[0] === 'price');
  const css = `.rep{line-height:1.4;color:#000}.rep h1{font-size:13pt;text-align:center;margin:0}.rep p{text-align:center;margin:0;padding-bottom:2mm;font-size:9pt}.rep table{width:100%;border-collapse:collapse}
  .rep tr:last-child td{border-bottom:.2mm solid #555}.rep th,.rep td{border:.2mm solid #555;padding:.9mm 1.2mm;color:#000;font-size:${size}pt;white-space:normal;vertical-align:top;overflow-wrap:anywhere}.rep th{text-align:center;font-weight:600;overflow-wrap:normal}.rep .n{text-align:right;white-space:nowrap}.rep .w{white-space:nowrap}
  .rep.page{padding:${TOP}mm ${X}mm 0}.rep .pn{position:absolute;right:${X}mm;bottom:5mm;font-size:9pt}.rep .bottom{position:absolute;left:${X}mm;right:${X}mm;bottom:${BOT}mm}${SIGN_CSS}`;
  const head = `<div class="hd"><h1>ทะเบียนครุภัณฑ์ ${esc(S.orgName)}</h1><p>${cond.length ? esc(cond.join(' · ')) + '<br>' : ''}${list.length.toLocaleString()} รายการ · เรียงตาม${sortText(sortKey())} · พิมพ์เมื่อ ${today}</p></div>`;
  const thead = `<thead><tr>${cols.map(c => `<th>${c[1]}${c[0] === 'year' && ce ? ' (ค.ศ.)' : ''}</th>`).join('')}</tr></thead>`;
  const rows = list.map(a => `<tr>${cols.map(c => `<td class="${c[2]}">${esc(val(a, c[0]))}</td>`).join('')}</tr>`);
  if (ip >= 0) rows.push(`<tr>${ip ? `<td colspan="${ip}" class="n"><b>รวมราคา</b></td>` : ''}<td class="n"><b>${money(list.reduce((s, a) => s + (Number(a.price) || 0), 0))}</b></td>${n - ip - 1 ? `<td colspan="${n - ip - 1}"></td>` : ''}</tr>`);

  await Promise.all([400, 600].map(w => document.fonts.load(`${w} 12pt "Plex Thai"`, 'กA').catch(() => {})));
  const box = document.createElement('div'); box.className = 'rep'; box.style.cssText = `position:absolute;left:-9999px;top:0;width:${W - 2 * X}mm;visibility:hidden`;
  box.innerHTML = `<style>${css}</style>${head}<table>${thead}<tbody>${rows.join('')}</tbody></table><div class="sb"></div>`; document.body.append(box);
  const pages = []; let sign = '', colg = '', over = false;
  try {
    const h = e => e.getBoundingClientRect().height, tb = $('table', box), tw = tb.getBoundingClientRect().width; over = tw > (W - 2 * X) * mm + 2;
    const hh = h($('.hd', box)), th = h($('thead', box)), rh = $$('tbody tr', box).map(h); colg = `<colgroup>${$$('th', box).map(t => `<col style="width:${t.getBoundingClientRect().width / tw * 100}%">`).join('')}</colgroup>`;
    if (members) sign = fitSign($('.sb', box), members, port ? 12 : 14);
    const sh = members ? h($('.sg', box)) + 2 * mm : 0, full = (H - TOP - BOT - 1.5) * mm, every = p.spos === 'all';
    const room = i => full - th - (i === 0 || p.hall ? hh : 0) - (every ? sh : 0);
    if (room(0) < Math.max(...rh) || (!every && full - th - hh - sh < Math.max(...rh))) throw new Error('ช่องลงชื่อสูงเกินหนึ่งแผ่น กรุณาใช้แนวตั้งหรือลดจำนวนกรรมการ');
    let cur = [], used = 0;
    rh.forEach((x, i) => { if (cur.length && used + x > room(pages.length)) { pages.push(cur); cur = []; used = 0; } cur.push(i); used += x; });
    pages.push(cur);
    if (members && !every && used + sh > room(pages.length - 1)) { // ช่องลงชื่อไม่พอ: ขึ้นแผ่นใหม่พร้อมรายการท้ายๆ ไม่ให้มีแต่ลายเซ็นลอยอยู่แผ่นเดียว
      const last = pages[pages.length - 1], mv = []; let s = 0;
      while (last.length > 1 && mv.length < 3 && s + rh[last[last.length - 1]] + sh <= room(pages.length)) { s += rh[last[last.length - 1]]; mv.unshift(last.pop()); }
      pages.push(mv);
    }
  } finally { box.remove(); }
  if (over) toast('คอลัมน์กว้างเกินกระดาษ ลองเลือกคอลัมน์น้อยลงหรือใช้แนวนอน', true);
  const html = pages.map((pg, i) => `<div class="page rep" style="width:${W}mm;height:${H}mm">${i === 0 || p.hall ? head : ''}${pg.length ? `<table style="table-layout:fixed">${colg}${thead}<tbody>${pg.map(k => rows[k]).join('')}</tbody></table>` : ''}${sign && (p.spos === 'all' || i === pages.length - 1) ? `<div class="${p.spos === 'all' ? 'bottom' : ''}">${sign}</div>` : ''}<div class="pn">หน้า ${i + 1} / ${pages.length}</div></div>`).join('');
  return doPrint(`@page{size:A4 ${p.dir};margin:0}${css}`, html);
}

// ---------- ช่องลงชื่อกรรมการ ----------
const SIGN_CSS = `.sg{color:#000;line-height:1.35}.sg-r{display:flex;justify-content:center}.sg-c{width:33.333%;padding:7mm 3mm 0;break-inside:avoid;overflow:hidden}
 .sg-g{display:grid;grid-template-columns:auto minmax(0,1fr) auto;column-gap:.5mm}.sg-g>*{white-space:nowrap}.sg-d{border-bottom:.35mm dotted #000;margin-bottom:.35em}.sg-n{grid-column:2;justify-self:center}.sg.wrap .sg-n{grid-column:1/-1;white-space:normal;text-align:center;overflow-wrap:anywhere}`;
/** แถวละไม่เกิน 3 คน เศษอยู่แถวแรกพร้อมประธาน: 4 = 1+3, 5 = 2+3, 6 = 3+3, 7 = 1+3+3 */
function signRows(m) { const out = [], k = m.length % 3 || Math.min(3, m.length); for (let i = 0; i < m.length; i += i ? 3 : k) out.push(m.slice(i, i ? i + 3 : k)); return out; }
function signHtml(m, pt, wrap) {
  return `<div class="sg ${wrap ? 'wrap' : ''}" style="font-size:${pt}pt">${signRows(m).map(r => `<div class="sg-r">${r.map(x => `<div class="sg-c"><div class="sg-g"><span>ลงชื่อ</span><span class="sg-d"></span><span>${esc(x.role)}</span><span class="sg-n">(${x.name ? esc(x.name) : '&nbsp;'.repeat(44)})</span>${x.position ? `<span class="sg-n">${esc(x.position)}</span>` : x.name ? '' : '<span class="sg-n">ตำแหน่ง ............................................</span>'}</div></div>`).join('')}</div>`).join('')}</div>`;
}
/** ลดขนาดตัวอักษรจนชื่อ ตำแหน่ง และเส้นลงชื่ออยู่ในช่องพอดี */
function fitSign(box, m, max) {
  const mm = 96 / 25.4;
  for (let pt = max; pt >= 8; pt -= .5) {
    box.innerHTML = signHtml(m, pt);
    if ($$('.sg-c', box).every(c => { const b = c.getBoundingClientRect(); return $('.sg-d', c).getBoundingClientRect().width >= Math.min(28 * mm, b.width * .34) && $$('.sg-n', c).every(x => { const r = x.getBoundingClientRect(); return r.left >= b.left + 2 && r.right <= b.right - 2; }); })) return box.innerHTML;
  }
  return box.innerHTML = signHtml(m, 8, true); // ยาวมาก ให้ขึ้นบรรทัดใหม่ได้
}
const BLANK = [{ role: 'ประธานกรรมการ' }, { role: 'กรรมการ' }, { role: 'กรรมการ' }];
const OLD_SCRIPT = () => `<div class="card"><p class="note warn">เมนูนี้ต้องใช้ script.gs รุ่น ${SCRIPT_VERSION}${isAdmin() ? '' : ' กรุณาแจ้งแอดมินให้อัปเดต'}</p>${isAdmin() ? '<a class="btn pri" href="#/settings/database">ไปหน้าอัปเดตสคริปต์</a>' : ''}</div>`;

function sCommittee(id) {
  if (!S.committees) { $('#st').innerHTML = OLD_SCRIPT(); return; }
  const cur = S.committees.find(c => c.id === id), m = cur ? cur.members.map(x => ({ ...x })) : BLANK.map(x => ({ ...x, name: '', position: '' }));
  $('#st').innerHTML = `<p class="soft">ใช้ลงชื่อท้ายรายงานตอนพิมพ์รายการ แอดมินและเจ้าหน้าที่เพิ่มหรือแก้ไขได้ ทำได้หลายชุด เช่น ชุดตรวจสอบประจำปี ชุดจำหน่าย</p>
  <form class="card" id="cf"><h2>${cur ? 'แก้ไขชุดกรรมการ' : 'เพิ่มชุดกรรมการ'}</h2><label class="f"><span>ชื่อชุด</span><input name="cname" required maxlength="100" value="${esc(cur?.name)}" placeholder="เช่น คณะกรรมการตรวจสอบพัสดุประจำปี 2569"></label>
  <div id="mem" style="margin-top:14px"></div><button type="button" class="btn" id="madd">เพิ่มกรรมการ</button>
  <h3 style="font-size:1rem;margin:20px 0 6px">ตัวอย่างการจัดวาง</h3><div style="border:1px solid var(--line);border-radius:8px;background:#fff;padding:0 8px 14px;overflow-x:auto"><style>${SIGN_CSS}</style><div id="cpv" style="min-width:640px"></div></div>
  <p class="note bad" id="cerr" role="alert" hidden style="margin:14px 0 0"></p><div class="row" style="margin-top:16px"><button class="btn pri">บันทึกชุดกรรมการ</button>${cur ? '<button type="button" class="btn" id="cx">ยกเลิก</button>' : ''}</div>
  <datalist id="dl-role"><option value="กรรมการ"><option value="กรรมการและเลขานุการ"><option value="กรรมการและผู้ช่วยเลขานุการ"></datalist><datalist id="dl-pp">${S.lookups.persons.map(x => `<option value="${esc(x.name)}">`).join('')}</datalist></form>
  <div class="tbl"><table><thead><tr><th>ชุดกรรมการ</th><th>รายชื่อ</th><th></th></tr></thead><tbody>${S.committees.map(c => `<tr><td><b>${esc(c.name)}</b></td><td class="small">${c.members.map(x => `${esc(x.name)} <span class="soft">${esc(x.role)}</span>`).join('<br>')}</td><td class="n"><button class="btn" data-ce="${esc(c.id)}">แก้ไข</button> <button class="btn bad" data-cd="${esc(c.id)}">ลบ</button></td></tr>`).join('') || '<tr><td colspan="3" class="soft">ยังไม่มีชุดกรรมการ</td></tr>'}</tbody></table></div>`;
  const pv = () => fitSign($('#cpv'), m, 12);
  const draw = () => {
    $('#mem').innerHTML = m.map((x, i) => `<div data-i="${i}" style="border:1px solid var(--line);border-radius:8px;padding:12px;margin-bottom:10px"><div class="row" style="justify-content:space-between;margin-bottom:8px"><b>${i ? 'กรรมการคนที่ ' + i : 'ประธาน (อยู่คนแรกเสมอ)'}</b><div class="row">${i > 1 ? '<button type="button" class="btn" data-up>เลื่อนขึ้น</button>' : ''}${i && i < m.length - 1 ? '<button type="button" class="btn" data-dn>เลื่อนลง</button>' : ''}${i ? '<button type="button" class="btn bad" data-rm>เอาออก</button>' : ''}</div></div>
    <div class="filters" style="margin:0"><label class="f"><span>ชื่อ-สกุล (ใส่คำนำหน้าด้วย)</span><input data-k="name" list="dl-pp" value="${esc(x.name)}" autocomplete="off" placeholder="นายสมชาย ใจดี"></label><label class="f"><span>ตำแหน่ง</span><input data-k="position" value="${esc(x.position)}" autocomplete="off" placeholder="เจ้าพนักงานพัสดุชำนาญงาน"></label><label class="f"><span>ลงชื่อในฐานะ</span><input data-k="role" ${i ? 'list="dl-role"' : ''} value="${esc(x.role)}" autocomplete="off"></label></div></div>`).join('');
    $$('#mem [data-i]').forEach(b => {
      const i = +b.dataset.i, on = (q, f) => { if ($(q, b)) $(q, b).onclick = () => { f(); draw(); }; };
      on('[data-up]', () => { [m[i - 1], m[i]] = [m[i], m[i - 1]]; }); on('[data-dn]', () => { [m[i + 1], m[i]] = [m[i], m[i + 1]]; }); on('[data-rm]', () => m.splice(i, 1));
      $$('[data-k]', b).forEach(e => e.oninput = () => {
        m[i][e.dataset.k] = e.value; $('#cerr').hidden = true;
        const p = e.dataset.k === 'name' && S.lookups.persons.find(y => y.name === e.value); if (p && p.extra && !m[i].position) $('[data-k=position]', b).value = m[i].position = p.extra;
        pv();
      });
    });
    $('#madd').disabled = m.length >= 12; pv();
  };
  $('#madd').onclick = () => { m.push({ role: 'กรรมการ', name: '', position: '' }); draw(); $('#mem [data-i]:last-child [data-k=name]').focus(); };
  if ($('#cx')) $('#cx').onclick = () => sCommittee();
  $('#cf').onsubmit = ev => {
    ev.preventDefault(); const er = $('#cerr'); er.hidden = true;
    busy($('.pri', ev.target), async () => {
      try {
        const miss = m.findIndex(x => !x.name.trim()); if (miss >= 0) throw new Error((miss ? `กรรมการคนที่ ${miss}` : 'ประธาน') + ' ยังไม่ได้ใส่ชื่อ ถ้าไม่ใช้ให้กด "เอาออก"');
        const r = await api('saveCommittee', { id: cur?.id, name: ev.target.elements.cname.value, members: m }); S.committees = r.committees; toast('บันทึกชุดกรรมการแล้ว'); sCommittee(); scrollTo(0, 0);
      } catch (e) { er.textContent = 'บันทึกไม่ได้: ' + e.message; er.hidden = false; }
    });
  };
  $$('[data-ce]').forEach(b => b.onclick = () => { sCommittee(b.dataset.ce); scrollTo(0, 0); });
  $$('[data-cd]').forEach(b => b.onclick = () => { const c = S.committees.find(x => x.id === b.dataset.cd); if (confirm(`ลบชุด "${c.name}"?`)) busy(b, async () => { S.committees = (await api('deleteCommittee', { id: c.id })).committees; sCommittee(); toast('ลบแล้ว'); }); });
  draw();
}

// ---------- ตั้งค่า ----------
function vSettings(tab) {
  if (!tab || (!isAdmin() && ['import', 'data', 'database'].includes(tab))) tab = 'years';
  const tabs = [...Object.entries(LOOK).map(([k, v]) => [k, v[0]]), ['committee', 'กรรมการลงชื่อ'], ['users', 'ผู้ใช้งานระบบ'], ...(isAdmin() ? [['import', 'นำเข้า Excel'], ['data', 'จัดการข้อมูล'], ['database', 'ฐานข้อมูล']] : [])];
  page(`<div class="head"><h1>ตั้งค่า</h1><a class="btn mob" href="#/account">บัญชีของฉัน</a></div><div class="tabs">${tabs.map(([k, t]) => `<a href="#/settings/${k}" class="${k === tab ? 'on' : ''}">${t}</a>`).join('')}</div><div id="st"></div>`, 'settings');
  const on = $('.tabs .on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  if (LOOK[tab]) sLookup(tab); else if (tab === 'committee') sCommittee(); else if (tab === 'users') sUsers(); else if (tab === 'import') sImport(); else if (tab === 'data') sData(); else sDatabase();
}
const HELP = {
  years: 'ปีงบประมาณของการนำเข้าครุภัณฑ์ ใส่เป็น พ.ศ. 4 หลัก', categories: 'กลุ่มใหญ่ เช่น ครุภัณฑ์คอมพิวเตอร์ ครุภัณฑ์สำนักงาน', kinds: 'ชนิดย่อยที่อยู่ในประเภท เช่น โน้ตบุ๊ก อยู่ในครุภัณฑ์คอมพิวเตอร์',
  sources: 'เช่น เงินงบประมาณ เงินบริจาค', depts: 'ส่วนงานหรือสถานที่ที่นำครุภัณฑ์ไปใช้', statuses: 'แต่ละสภาพจะเป็นกลุ่มแยกในหน้ารายการ', persons: 'แก้ชื่อที่นี่แล้วจะเปลี่ยนในครุภัณฑ์ทุกชิ้น ถ้าจะเปลี่ยนตัวผู้รับผิดชอบ ให้กรองในหน้ารายการ เลือกทั้งหมด แล้วเปลี่ยนพร้อมกัน',
};
function sLookup(k, edit) {
  const [title, field] = LOOK[k], list = S.lookups[k], e = list.find(x => x.id === edit) || {}, extra = k === 'kinds' ? 'อายุการใช้งาน (ปี)' : k === 'persons' ? 'ตำแหน่ง' : '';
  const n = {}; S.assets.forEach(a => n[a[field]] = (n[a[field]] || 0) + 1);
  const rows = [...list].sort((a, b) => k === 'years' ? b.name - a.name : k === 'statuses' ? 0 : (a.parent || '').localeCompare(b.parent || '', 'th') || a.name.localeCompare(b.name, 'th'));
  $('#st').innerHTML = `<p class="soft">${HELP[k]}</p><form class="card grid" id="lk"><h2 class="wide">${edit ? 'แก้ไข' : 'เพิ่ม'}${title}</h2>
  <label class="f"><span>${k === 'persons' ? 'ชื่อ-สกุล' : title}</span><input name="name" required value="${esc(e.name)}" ${k === 'years' ? 'inputmode="numeric" maxlength="4" placeholder="2569"' : ''}></label>
  ${k === 'kinds' ? `<label class="f"><span>อยู่ในประเภท</span><select name="parent" required>${opts('categories', e.parent, 'เลือกประเภท')}</select>${S.lookups.categories.length ? '' : '<small>ยังไม่มีประเภท ให้เพิ่มที่แท็บประเภทครุภัณฑ์ก่อน</small>'}</label>` : ''}
  ${extra ? `<label class="f"><span>${extra}</span><input name="extra" value="${esc(e.extra)}" ${k === 'kinds' ? 'type="number" min="1"' : ''}><small>${k === 'kinds' ? 'ไม่บังคับ ใช้เติมให้อัตโนมัติตอนเพิ่มครุภัณฑ์' : 'ไม่บังคับ'}</small></label>` : ''}
  <div class="row wide"><button class="btn pri">${edit ? 'บันทึก' : 'เพิ่ม'}</button>${edit ? '<button type="button" class="btn" id="cx">ยกเลิก</button>' : ''}</div></form>
  <div class="tbl"><table><thead><tr><th>${title}</th>${k === 'kinds' ? '<th>อยู่ในประเภท</th>' : ''}${extra ? `<th>${extra}</th>` : ''}<th class="n">ครุภัณฑ์</th><th></th></tr></thead><tbody>${rows.map(x => `<tr><td>${esc(x.name)}</td>${k === 'kinds' ? `<td>${esc(x.parent) || '<span class="flag">ยังไม่ระบุ</span>'}</td>` : ''}${extra ? `<td>${esc(x.extra)}</td>` : ''}<td class="n">${n[x.name] || 0}</td><td class="n"><button class="btn" data-e="${x.id}">แก้ไข</button> <button class="btn bad" data-d="${x.id}">ลบ</button></td></tr>`).join('') || '<tr><td colspan="5" class="soft">ยังไม่มีรายการ</td></tr>'}</tbody></table></div>`;
  if ($('#cx')) $('#cx').onclick = () => sLookup(k);
  $('#lk').onsubmit = ev => { ev.preventDefault(); const f = Object.fromEntries(new FormData(ev.target)); busy($('.pri', ev.target), async () => { await api('saveLookup', { kind: k, id: edit, ...f }); await load(); sLookup(k); toast('บันทึกแล้ว'); if (!edit) $('#lk').elements.name.focus(); }); };
  $$('[data-e]').forEach(b => b.onclick = () => { sLookup(k, b.dataset.e); $('#lk').elements.name.focus(); scrollTo(0, 0); });
  $$('[data-d]').forEach(b => b.onclick = () => { const x = list.find(i => i.id === b.dataset.d); if (confirm(`ลบ "${x.name}"?`)) busy(b, async () => { await api('deleteLookup', { kind: k, id: x.id }); await load(); sLookup(k); toast('ลบแล้ว'); }); });
}
async function sUsers(edit) {
  let list; $('#st').innerHTML = '<p class="soft">กำลังโหลด…</p>';
  try { list = await api('listUsers'); } catch (e) { $('#st').innerHTML = `<p class="note bad">${esc(e.message)}</p>`; return; }
  if (!location.hash.includes('settings/users')) return;
  const e = list.find(x => x.username === edit);
  $('#st').innerHTML = `<p class="soft">เจ้าหน้าที่จัดการได้เหมือนแอดมิน ยกเว้นนำเข้า Excel จัดการฐานข้อมูล และจัดการบัญชีแอดมิน</p><form class="card grid" id="uf"><h2 class="wide">${e ? 'แก้ไข ' + esc(e.username) : 'เพิ่มผู้ใช้งาน'}</h2>
  <label class="f"><span>ชื่อ-สกุล</span><input name="name" required value="${esc(e?.name)}"></label>
  <label class="f"><span>ชื่อผู้ใช้</span><input name="username" required value="${esc(e?.username)}" ${e ? 'readonly' : ''} autocapitalize="none" autocomplete="off" placeholder="เช่น somchai"><small>ภาษาอังกฤษตัวเล็กหรือตัวเลข 3 ตัวขึ้นไป ห้ามเว้นวรรค ใช้ภาษาไทยไม่ได้</small></label>
  <label class="f"><span>${e ? 'ตั้งรหัสผ่านใหม่' : 'รหัสผ่าน'}</span><input name="pass" type="password" minlength="8" ${e ? '' : 'required'} autocomplete="new-password"><small>${e ? 'เว้นว่างถ้าไม่เปลี่ยน' : 'อย่างน้อย 8 ตัว'}</small></label>
  <label class="f"><span>สิทธิ์</span><select name="role"><option value="staff">เจ้าหน้าที่</option>${isAdmin() ? `<option value="admin" ${e?.role === 'admin' ? 'selected' : ''}>แอดมิน</option>` : ''}</select></label>
  ${e ? `<label class="check wide"><input type="checkbox" name="active" ${e.active ? 'checked' : ''}>เข้าใช้งานได้</label>` : ''}
  <p class="note bad wide" id="uerr" role="alert" hidden></p>
  <div class="row wide"><button class="btn pri">${e ? 'บันทึก' : 'เพิ่มผู้ใช้งาน'}</button>${e ? '<button type="button" class="btn" id="cx">ยกเลิก</button>' : ''}</div></form>
  <div class="tbl"><table><tbody>${list.map(u => `<tr><td>${esc(u.name)}<div class="soft small">${esc(u.username)}</div></td><td>${u.role === 'admin' ? 'แอดมิน' : 'เจ้าหน้าที่'}${u.active ? '' : '<div class="flag">ปิดการใช้งาน</div>'}</td><td class="n">${isAdmin() || u.role !== 'admin' ? `<button class="btn" data-u="${esc(u.username)}">แก้ไข</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
  if ($('#cx')) $('#cx').onclick = () => sUsers();
  $$('[data-u]').forEach(b => b.onclick = () => sUsers(b.dataset.u));
  $('#uf').onsubmit = ev => {
    ev.preventDefault(); const f = ev.target.elements;
    const name = f.username.value.trim().toLowerCase(), stop = m => { $('#uerr').textContent = m; $('#uerr').hidden = false; };
    $('#uerr').hidden = true;
    if (!/^[a-z0-9._-]{3,30}$/.test(name)) return stop('บันทึกไม่ได้: ชื่อผู้ใช้ต้องเป็นภาษาอังกฤษหรือตัวเลข 3–30 ตัว ไม่มีเว้นวรรค ส่วนช่องชื่อ-สกุลใช้ภาษาไทยได้');
    if (!e && list.some(x => x.username === name)) return stop(`บันทึกไม่ได้: มีชื่อผู้ใช้ "${name}" แล้ว ถ้าจะเปลี่ยนสิทธิ์ ให้กดแก้ไขที่รายชื่อด้านล่าง`);
    busy($('.pri', ev.target), async () => {
     try {
      const self = e && e.username === S.user.username && f.pass.value, pass = f.pass.value ? await derive(f.username.value, f.pass.value) : '';
      await api('saveUser', { isNew: !e, name: f.name.value, username: f.username.value, role: f.role.value, active: e ? f.active.checked : true, pass });
      if (self) store.set('token', (await api('login', { username: e.username, pass })).token);
      toast(`${e ? 'บันทึก' : 'เพิ่ม'}${f.role.value === 'admin' ? 'แอดมิน' : 'เจ้าหน้าที่'} "${f.name.value}" แล้ว`); sUsers();
     } catch (er) { stop('บันทึกไม่ได้: ' + er.message); }
    });
  };
}

// ---------- นำเข้า Excel ----------
const ALIAS = {
  acquired: ['วันที่ได้มา', 'วันที่ได้รับ', 'วันเดือนปี', 'วันที่'], year: ['ปีงบ', 'ปี พ.ศ'], category: ['ประเภทครุภัณฑ์', 'ประเภท', 'หมวด'], kind: ['ชนิด'],
  no: ['เลขที่ครุภัณฑ์', 'เลขครุภัณฑ์', 'หมายเลขครุภัณฑ์', 'รหัสครุภัณฑ์', 'เลขทะเบียน'], name: ['รายการ', 'ชื่อครุภัณฑ์', 'รายละเอียด', 'ชื่อ'], price: ['ราคา', 'มูลค่า'],
  source: ['แหล่งที่มา', 'แหล่งเงิน', 'ที่มา', 'วิธีการได้มา'], sourceNo: ['เลขครุภัณฑ์จากแหล่ง', 'เลขเดิม', 'เลขจากแหล่ง'], dept: ['ประจำอยู่', 'สถานที่', 'ส่วนงาน', 'หน่วยงาน', 'ที่ตั้ง'],
  life: ['อายุการใช้งาน'], status: ['สภาพ', 'สถานะ'], person: ['ผู้รับผิดชอบ', 'ผู้ดูแล', 'ผู้ใช้'],
};
function autoMatch(heads) {
  const used = new Set(), out = {}, n = s => String(s).replace(/\s+/g, '');
  ['sourceNo', 'no', 'acquired', 'year', 'category', 'kind', 'source', 'dept', 'life', 'status', 'person', 'price', 'name'].forEach(k => {
    let best = -1;
    for (const al of [LABEL[k], ...ALIAS[k]]) {
      best = heads.findIndex((h, i) => !used.has(i) && n(h) === n(al));
      if (best < 0) best = heads.findIndex((h, i) => !used.has(i) && n(h).includes(n(al)) && !(k === 'life' && /ปัจจุบัน/.test(h)) && !(k === 'no' && /แหล่ง/.test(h)));
      if (best >= 0) break;
    }
    if (best >= 0) { used.add(best); out[k] = best; }
  });
  return out;
}
// ---------- อ่านวันที่จาก Excel ----------
const MONTHS_EN = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const PART = { d: 'วันที่', m: 'เดือน', b: 'ปี พ.ศ.', c: 'ปี ค.ศ.' };
function monthNo(t) {
  const n = t.replace(/\./g, '').toLowerCase(); let i = MONTHS_FULL.indexOf(n);
  if (i < 0) i = MONTHS.findIndex(x => x.replace(/\./g, '') === n);
  if (i < 0) i = MONTHS_EN.findIndex(x => n.length >= 3 && n.startsWith(x));
  return i + 1;
}
/** แยกวันที่เป็นสามส่วน: {ser} = วันที่จริงของ Excel, {t:[..]} = ข้อความสามส่วน, null = ไม่ใช่วันที่ */
function splitDate(v) {
  if (typeof v === 'number' && v > 20000 && v < 300000) { const d = XLSX.SSF.parse_date_code(v); return { ser: [d.y, d.m, d.d] }; }
  const s = arab(v).replace(/วันที่|เดือน|พ\.?\s?ศ\.?|ค\.?\s?ศ\.?/g, ' ').replace(/[T\s]+\d{1,2}:\d{2}.*$/, '').trim();
  let m = /^(\d{4})(\d{4})$/.exec(s);
  if (m) return { sep: '8', t: /^(19|20|2[4-6])/.test(m[1]) && +m[2].slice(0, 2) <= 31 && !(/^(19|20|25)/.test(m[2])) ? [m[1], m[2].slice(0, 2), m[2].slice(2)] : [m[1].slice(0, 2), m[1].slice(2), m[2]] };
  const t = s.match(/\d+|[ก-์a-z][ก-์a-z.]*/gi) || [];
  return t.length === 3 && t.every(x => /^\d{1,2}$|^\d{4}$/.test(x) || monthNo(x)) ? { t, sep: (/^\d+\s*([^\d\s])/.exec(s) || [0, ' '])[1] } : null;
}
const kindOf = x => /^\d{4}$/.test(x) ? (+x > 2400 ? 'b' : 'c') : /^\d/.test(x) ? 'n' : 'N';
// แบบที่เขียนต่างกัน (ตำแหน่งปี ชื่อเดือน ตัวคั่น) แยกเป็นคนละกลุ่ม
const sigOf = x => { const k = x.t.map(kindOf).join(''); return k + (k.includes('N') ? '' : x.sep); };
/** เดาความหมายของแต่ละส่วนจากค่าทั้งกลุ่ม */
function guessParts(sig, list) {
  const p = [...sig.slice(0, 3)].map(k => k === 'N' ? 'm' : k === 'n' ? '' : k), max = [0, 1, 2].map(i => Math.max(...list.map(t => +t[i] || 0)));
  const hasY = () => p.some(x => x === 'b' || x === 'c');
  if (!hasY()) { let y = [0, 1, 2].find(i => !p[i] && max[i] > 31); if (y === undefined) y = p[2] ? 0 : 2; p[y] = max[y] >= 43 || max[y] > 31 ? 'b' : 'c'; if (max[y] <= 31) p[y] = 'b'; }
  const rest = [0, 1, 2].filter(i => !p[i]); let sure = true;
  if (rest.length === 1) p[rest[0]] = p.includes('m') ? 'd' : 'm';
  else if (rest.length === 2) {
    const [x, y] = rest, dFirst = max[x] > 12 ? true : max[y] > 12 ? false : null; sure = dFirst !== null;
    const df = sure ? dFirst : p.indexOf(p.find(k => k === 'b' || k === 'c')) !== 0;
    p[x] = df ? 'd' : 'm'; p[y] = df ? 'm' : 'd';
  }
  if (!/b|c/.test(sig)) sure = false;
  return { p: p.join(''), sure };
}
function makeDate(y, m, d) {
  y = +y; m = +m; d = +d; const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && y <= new Date().getFullYear() + 1 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
}
function readParts(t, p) {
  if (!okParts(p)) return null;
  const at = k => t[p.indexOf(k)], be = p.includes('b'), ys = at(be ? 'b' : 'c'), ms = at('m'); let y = +ys;
  if (!/^\d+$/.test(ys) || !/^\d+$/.test(at('d'))) return null;
  if (ys.length < 3) y += be ? 2500 : (y > new Date().getFullYear() - 1999 ? 1900 : 2000);
  return makeDate(be ? y - 543 : y, /^\d/.test(ms) ? ms : monthNo(ms), at('d'));
}
function readSerial([y, m, d], mode) {
  if (y > 2400) y -= 543; // พิมพ์ปี พ.ศ. ไว้ในช่องวันที่ของ Excel
  else if (mode === 'be2') y = (y % 100) + 2500 - 543; // พิมพ์ปี พ.ศ. 2 หลัก แล้ว Excel เข้าใจเป็น ค.ศ.
  return mode === 'swap' ? makeDate(y, d, m) : makeDate(y, m, d);
}
const fullDate = iso => iso ? `${thDate(iso, 'dmb|full').replace(/(\d+)$/, 'พ.ศ. $1')} (ค.ศ. ${iso.slice(0, 4)})` : '';
/** ตัวเลือกรูปแบบวันที่ที่ระบบใช้แสดงและส่งออก */
function outFmtHtml(f) {
  const { p, st } = fmtOf(f), sel = i => `<label class="f"><span>ส่วนที่ ${i + 1}</span><select data-out="${i}">${Object.entries(PART).map(([k, t]) => `<option value="${k}" ${p[i] === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
  return `<div class="filters">${[0, 1, 2].map(sel).join('')}<label class="f"><span>แบบของเดือน</span><select data-out="st">${[['short', 'ม.ค.'], ['full', 'มกราคม'], ['num', '01 (ตัวเลข)']].map(([k, t]) => `<option value="${k}" ${st === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div><p id="outex" style="margin:10px 0 0"></p>`;
}
function bindOutFmt(cb) {
  const val = () => [0, 1, 2].map(i => $(`[data-out="${i}"]`).value).join('') + '|' + $('[data-out=st]').value;
  const run = () => { const v = val(), ok = okParts(v.split('|')[0]); $('#outex').innerHTML = ok ? `ตัวอย่าง: 31 มกราคม 2566 จะแสดงเป็น <b>${esc(thDate('2023-01-31', v))}</b>` : '<span class="flag">ต้องมีวันที่ เดือน และปี อย่างละหนึ่งส่วน</span>'; cb(ok ? v : ''); };
  $$('[data-out]').forEach(s => s.onchange = run); run();
}
function parseNum(v) { if (v === '' || v == null) return ''; const s = arab(v).replace(/,/g, '').replace(/\s*(บาท|ปี|฿|\.-|-)\s*$/, '').trim(); return s !== '' && isFinite(s) && +s >= 0 ? +s : null; }
function sImport() {
  let wb, rows, sheetName = '', fix = {}, okay = new Set(), editing = 0, issShown = 50, opt = null, headRow = 0, heads = [], map = {}, dfmt = {}, serMode = 'asis', outFmt = fmtOf(S.dateFmt).p + '|' + fmtOf(S.dateFmt).st;
  $('#st').innerHTML = `<div class="card"><h2>1. เลือกไฟล์ Excel</h2><input type="file" id="file" accept=".xlsx,.xls,.csv"><p class="soft small" style="margin-bottom:0">ไม่จำเป็นต้องมีครบทุกคอลัมน์ ต้องมีอย่างน้อยเลขที่ครุภัณฑ์ ส่วนที่ขาดเติมภายหลังได้</p></div>${S.assets.length ? `<p class="note">ในระบบมีอยู่แล้ว ${S.assets.length.toLocaleString()} รายการ ถ้าต้องการลบของเดิมแล้วเริ่มใหม่ ไปที่ <a href="#/settings/data">จัดการข้อมูล</a></p>` : ''}<div id="im"></div>`;
  $('#file').onchange = async ev => {
    const file = ev.target.files[0]; if (!file) return; $('#im').innerHTML = '<p class="soft">กำลังอ่านไฟล์…</p>';
    try {
      await loadLib('lib/xlsx.full.min.js');
      const buf = await file.arrayBuffer(); dfmt = {}; serMode = 'asis';
      if (/\.csv$/i.test(file.name)) { // อ่านเป็นข้อความ ไม่ให้ตัวอ่านสลับวันกับเดือนเอง
        let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { t = new TextDecoder('windows-874').decode(buf); }
        wb = XLSX.read(t.replace(/^\uFEFF/, ''), { type: 'string', raw: true });
      } else wb = XLSX.read(buf, { cellDates: false });
      pick(wb.SheetNames[0]);
    } catch (e) { $('#im').innerHTML = `<p class="note bad">อ่านไฟล์นี้ไม่ได้ ${esc(e.message)}</p>`; }
  };
  const pick = (name, hr) => {
    const ws = wb.Sheets[name]; rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true });
    if (hr === undefined) { // หาแถวหัวตารางจากแถวที่จับคู่ชื่อคอลัมน์ได้มากที่สุด
      let best = 0; headRow = 0;
      rows.slice(0, 20).forEach((r, i) => { const c = Object.keys(autoMatch(r.map(v => typeof v === 'string' ? v : ''))).length; if (c > best) { best = c; headRow = i; } });
    } else headRow = hr;
    const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
    heads = Array.from({ length: width }, (_, i) => String((rows[headRow] || [])[i] ?? '').trim() || `คอลัมน์ ${XLSX.utils.encode_col(i)}`);
    map = autoMatch(heads); dfmt = {}; sheetName = name; fix = {}; okay = new Set(); editing = 0; issShown = 50; opt = null; draw(name);
  };
  const body = () => rows.slice(headRow + 1).map((r, i) => ({ r, line: headRow + i + 2 })).filter(x => x.r.some(v => String(v).trim() !== ''));
  const draw = name => {
    const b = body(), sample = i => { const x = b.find(y => String(y.r[i] ?? '').trim() !== ''); return x ? x.r[i] : ''; };
    $('#im').innerHTML = `<div class="card grid"><label class="f"><span>ชีต</span><select id="ws">${wb.SheetNames.map(s => `<option ${s === name ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
    <label class="f"><span>หัวตารางอยู่แถวที่</span><input type="number" id="hr" min="1" value="${headRow + 1}"><small>พบข้อมูล ${b.length.toLocaleString()} แถว</small></label></div>
    <div class="card"><h2>2. จับคู่คอลัมน์</h2><p class="soft small">ระบบจับคู่ให้ก่อนแล้ว ตรวจและแก้ได้</p><div class="tbl"><table><thead><tr><th>คอลัมน์ในระบบ</th><th>คอลัมน์ใน Excel</th><th>ตัวอย่างข้อมูล</th></tr></thead><tbody>
    ${FIELDS.map(([k, l]) => `<tr><td><b>${l}</b>${k === 'no' ? ' <span class="flag">จำเป็น</span>' : ''}</td><td><select data-m="${k}" aria-label="${l}"><option value="">ไม่มีในไฟล์ (เติมภายหลัง)</option>${heads.map((h, i) => `<option value="${i}" ${map[k] === i ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></td><td class="small" id="sm-${k}"></td></tr>`).join('')}</tbody></table></div></div>
    <div id="dcard"></div><div class="card"><h2>4. ตัวเลือก</h2><div class="grid"><label class="f"><span>ถ้าเลขครุภัณฑ์มีในระบบแล้ว</span><select id="dup"><option value="skip">ข้าม ไม่แตะข้อมูลเดิม</option><option value="fill">เติมเฉพาะช่องที่ยังว่าง</option><option value="overwrite">ใช้ข้อมูลจาก Excel ทับ</option></select></label>
    <label class="f"><span>รายการที่ไม่มีสภาพ ให้ตั้งเป็น</span><select id="dst">${opts('statuses', '', 'เว้นว่างไว้')}</select></label></div>
    <label class="check"><input type="checkbox" id="fy" checked>หาปีงบประมาณจากวันที่ได้มา ถ้าในไฟล์ไม่มี</label></div>
    <div id="chk"></div>`;
    $('#ws').onchange = e => pick(e.target.value); $('#hr').onchange = e => pick(name, Math.max(0, (+e.target.value || 1) - 1));
    const samples = () => FIELDS.forEach(([k]) => { $('#sm-' + k).textContent = map[k] === undefined ? '' : k === 'acquired' ? 'ดูขั้นที่ 3' : sample(map[k]); });
    $$('[data-m]').forEach(s => s.onchange = () => { s.value === '' ? delete map[s.dataset.m] : map[s.dataset.m] = +s.value; samples(); if (s.dataset.m === 'acquired') { dfmt = {}; dateCard(); } check(); });
    if (opt) { $('#dup').value = opt.dup; $('#dst').value = opt.dst; $('#fy').checked = opt.fy; }
    ['dup', 'dst', 'fy'].forEach(i => $('#' + i).onchange = check); samples(); dateCard(); check();
  };
  const readDate = v => { const x = splitDate(v); return !x ? null : x.ser ? readSerial(x.ser, serMode) : readParts(x.t, dfmt[sigOf(x)].p); };
  const dateCard = () => {
    const box = $('#dcard'); if (map.acquired === undefined) { box.innerHTML = ''; return; }
    const G = {}, ser = [], odd = [];
    body().forEach(({ r }) => { const v = r[map.acquired]; if (v == null || String(v).trim() === '') return; const x = splitDate(v); if (!x) odd.push(v); else if (x.ser) ser.push(v); else (G[sigOf(x)] ||= []).push({ v, t: x.t }); });
    const keys = Object.keys(G).sort((a, b) => G[b].length - G[a].length);
    keys.forEach(k => { dfmt[k] ||= guessParts(k, G[k].map(x => x.t)); });
    box.innerHTML = `<div class="card"><h2>3. รูปแบบวันที่</h2><h3 style="font-size:1rem;margin:0 0 4px">3.1 อ่านขาเข้า: แต่ละส่วนในไฟล์คืออะไร</h3><p class="soft small">ระบบแยกวันที่ที่เขียนต่างกันเป็นกลุ่ม และเดาให้ก่อน ตรวจช่อง "อ่านได้เป็น" แล้วแก้ได้ทีละกลุ่ม</p>
    ${keys.map((k, n) => `<div class="dg" data-g="${k}" style="border:1px solid var(--line);border-radius:8px;padding:14px;margin-bottom:12px"><b>กลุ่มที่ ${n + 1}</b> · ${G[k].length.toLocaleString()} แถว · เช่น <span class="mono">${esc(G[k][0].v)}</span><div class="filters">${[0, 1, 2].map(i => `<label class="f"><span>ส่วนที่ ${i + 1} (<span class="mono">${esc(G[k][0].t[i])}</span>)</span><select data-p="${i}">${Object.entries(PART).map(([c, t]) => `<option value="${c}" ${dfmt[k].p[i] === c ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}</div><div class="ex" style="margin-top:10px"></div></div>`).join('')}
    ${ser.length ? `<div class="dg" data-g="ser" style="border:1px solid var(--line);border-radius:8px;padding:14px;margin-bottom:12px"><b>ช่องที่ Excel เก็บเป็นวันที่จริง</b> · ${ser.length.toLocaleString()} แถว<label class="f" style="margin-top:10px"><span>วิธีอ่าน</span><select id="serm"><option value="asis">ใช้ตามที่ Excel เก็บไว้ (ปี พ.ศ. 4 หลัก แปลงเป็น ค.ศ. ให้เอง)</option><option value="swap">สลับวันที่กับเดือน</option><option value="be2">ปีพิมพ์เป็น พ.ศ. 2 หลัก (Excel เก็บเป็น 1966 แต่หมายถึง 2566)</option></select></label><div class="ex" style="margin-top:10px"></div></div>` : ''}
    ${odd.length ? `<p class="note warn">ไม่ใช่วันที่ที่มีครบสามส่วน ${odd.length} แถว เช่น ${esc([...new Set(odd)].slice(0, 5).join(', '))} จะเว้นวันที่ว่างไว้</p>` : ''}
    <h3 style="font-size:1rem;margin:18px 0 4px">3.2 นำเข้าจริง: ให้ระบบแสดงและส่งออกเป็นแบบใด</h3><p class="soft small">มีผลกับวันที่ทั้งระบบ แปลง พ.ศ. ↔ ค.ศ. ให้เอง เปลี่ยนภายหลังได้ที่ "จัดการข้อมูล"</p><div id="outbox">${outFmtHtml(outFmt)}</div></div>`;
    const ex = k => {
      const g = $(`.dg[data-g="${k}"]`), vs = k === 'ser' ? ser : G[k].map(x => x.v), res = vs.map(v => [v, readDate(v)]), bad = res.filter(x => !x[1]);
      const pick = []; const seen = new Set(), clear = x => +x[1].slice(5, 7) !== +x[1].slice(8); const good = res.filter(x => x[1]); [...good.filter(clear), ...good].forEach(x => { if (pick.length < 3 && !seen.has(x[1])) { seen.add(x[1]); pick.push(x); } });
      const raw = v => { if (k !== 'ser') return esc(v); const d = splitDate(v).ser; return `วัน ${d[2]} เดือน ${d[1]} ปี ${d[0]}`; };
      $('.ex', g).innerHTML = k !== 'ser' && !okParts(dfmt[k].p) ? '<span class="flag">ต้องเลือกวันที่ เดือน และปี อย่างละหนึ่งส่วน</span>' : `${pick.length ? `<div class="soft small">อ่านได้เป็น</div>${pick.map(x => `<div><span class="mono">${raw(x[0])}</span> → <b>${fullDate(x[1])}</b></div>`).join('')}` : ''}${bad.length ? `<div class="flag">อ่านไม่ได้ ${bad.length.toLocaleString()} แถว เช่น ${[...new Set(bad.map(x => raw(x[0])))].slice(0, 3).join(', ')}</div>` : ''}${k !== 'ser' && dfmt[k].sure === false ? '<div class="flag">ตัวเลขในกลุ่มนี้ตีความได้หลายแบบ กรุณาตรวจว่าวันที่ เดือน และปีถูกต้อง</div>' : ''}`;
    };
    [...keys, ...(ser.length ? ['ser'] : [])].forEach(ex);
    $$('.dg [data-p]').forEach(x => x.onchange = () => { const g = x.closest('.dg'), k = g.dataset.g; dfmt[k] = { p: $$('[data-p]', g).map(y => y.value).join('') }; ex(k); check(); });
    if ($('#serm')) { $('#serm').value = serMode; $('#serm').onchange = () => { serMode = $('#serm').value; ex('ser'); check(); }; }
    bindOutFmt(v => { outFmt = v; });
  };
  // ---- แถวที่มีปัญหา: ยืนยันนำเข้า หรือแก้ไขก่อน (fix = เฉพาะช่องที่แก้, okay = ข้อปัญหาที่ยืนยันแล้ว) ----
  const build = () => {
    const ready = [], issues = [], seen = {}, have = new Map(S.assets.map(a => [noKey(a.no), a])), dups = [], skip = $('#dup').value === 'skip';
    let dup = 0;
    body().forEach(({ r, line }) => {
      const d = {}, pr = [], e = fix[line] || {}, bad = (k, msg, fatal) => pr.push({ k, msg, fatal, raw: map[k] === undefined ? '' : r[map[k]] });
      Object.entries(map).forEach(([k, i]) => {
        let v = r[i]; if (k in e || v == null || String(v).trim() === '') return;
        if (k === 'no') v = normNo(v);
        else if (k === 'acquired') { const p = readDate(v); if (!p) { bad(k, `อ่านวันที่ "${v}" ไม่ได้`); return; } v = p; }
        else if (k === 'price' || k === 'life') { const p = parseNum(v); if (p === null) { bad(k, `อ่าน${LABEL[k]} "${v}" ไม่ได้`); return; } v = p; }
        else v = String(v).replace(/\s+/g, ' ').trim();
        if (k === 'year') { const w = v; v = arab(v).replace(/\D/g, ''); if (v.length === 2) v = '25' + v; if (/^20\d\d$/.test(v)) v = String(+v + 543); if (!/^25\d\d$/.test(v)) { bad(k, `อ่านปีงบประมาณ "${w}" ไม่ได้`); return; } }
        d[k] = v;
      });
      Object.entries(e).forEach(([k, v]) => { if (v !== '') d[k] = v; });
      const old = d.no ? have.get(noKey(d.no)) : null;
      if (!d.no) bad('no', 'ไม่มีเลขที่ครุภัณฑ์', true);
      else if (!/^[0-9A-Za-z][0-9A-Za-z\-/.]*$/.test(d.no)) bad('no', `เลขที่ "${d.no}" มีอักขระที่ใช้ไม่ได้`, true);
      else if (seen[noKey(d.no)]) bad('no', `เลขที่ ${d.no} ซ้ำกับแถว ${seen[noKey(d.no)]} ในไฟล์`, true);
      else seen[noKey(d.no)] = line;
      const fatal = pr.some(x => x.fatal), quiet = old && skip && !fatal; // มีในระบบแล้วและเลือก "ข้าม" จึงไม่ต้องถาม
      const sig = line + '|' + pr.map(x => x.msg).join('|'), row = { line, fileNo: map.no === undefined ? '' : normNo(r[map.no]), data: d, pr, sig, fatal, ok: !fatal && okay.has(sig), edited: line in fix };
      if ((!quiet && (pr.length || row.edited)) || editing === line) issues.push(row);
      if (old && !fatal) dups.push({ line, data: d, old });
      if (pr.length && !quiet && !row.ok) return;
      if (old) dup++;
      const out = { ...d };
      if ($('#fy').checked && !out.year && out.acquired) out.year = fiscal(out.acquired);
      if (!out.status && $('#dst').value && !old) out.status = $('#dst').value;
      ready.push({ line, data: out });
    });
    const fresh = Object.entries(LOOK).map(([k, [t, f]]) => [t, [...new Set(ready.map(o => o.data[f]).filter(Boolean))].filter(v => !S.lookups[k].some(x => x.name === String(v)))]).filter(x => x[1].length);
    return { ready: ready.sort((a, b) => by(SORTS.std)(a.data, b.data)), issues, dup, fresh, dups };
  };
  const held = x => x.pr.length > 0 && !x.ok; // แถวที่ยังรอผู้ใช้ตัดสินใจ
  const editForm = x => `<form data-ef="${x.line}" style="margin-top:12px"><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,220px),1fr));gap:12px">${FIELDS.map(([k, l]) => {
    const p = x.pr.find(y => y.k === k), look = Object.keys(LOOK).find(y => LOOK[y][1] === k), type = k === 'acquired' ? 'date' : k === 'price' || k === 'life' ? 'number' : 'text';
    return `<label class="f"><span>${l}${k === 'no' ? ' *' : ''}</span><input name="${k}" type="${type}" ${type === 'number' ? 'min="0" step="any"' : ''} value="${esc(x.data[k])}" ${look && k !== 'year' ? `list="dl-${look}"` : ''} autocomplete="off" ${p ? 'style="border:2px solid var(--bad)"' : ''}><small>${p ? `<span style="color:var(--bad)">ในไฟล์: ${esc(p.raw) || '(ว่าง)'}</span> ` : ''}${k === 'acquired' ? `<span data-dh>${esc(fullDate(x.data.acquired))}</span>` : ''}</small>${k === 'no' && !x.fileNo ? '<button type="button" class="btn" data-tmp style="margin-top:6px;width:100%">ยังไม่มีเลขจริง ใช้เลขชั่วคราว</button>' : ''}</label>`;
  }).join('')}</div><p class="note bad" data-ee hidden style="margin:10px 0 0"></p><div class="row" style="margin-top:12px"><button class="btn pri">บันทึกการแก้ไข</button><button type="button" class="btn" data-ec>ยกเลิก</button></div></form>`;
  const issueHtml = x => `<li data-line="${x.line}" style="border:1px solid var(--line);border-left:5px solid ${held(x) ? 'var(--scan)' : '#3d8b6d'};border-radius:8px;background:#fff;padding:12px 14px;margin-bottom:10px;list-style:none">
    <div><b>แถว ${x.line}</b> <span class="mono">${esc(x.data.no)}</span>${tempTag(x.data.no)} ${esc(x.data.name)}</div>
    ${x.pr.map(p => `<div ${x.ok ? '' : 'style="color:var(--bad)"'}>${esc(p.msg)}${p.fatal ? '' : ' <span class="soft">— ถ้ายืนยัน ช่องนี้จะเว้นว่าง</span>'}</div>`).join('')}
    ${editing === x.line ? editForm(x) : `<div class="row" style="margin-top:8px">${x.pr.length ? (x.ok ? '<b style="color:#1f6b4f">✓ ยืนยันแล้ว จะนำเข้า</b><button class="btn" data-un>ยกเลิกการยืนยัน</button>' : x.fatal ? '<span class="soft small">ต้องแก้ไขก่อน จึงจะนำเข้าได้</span>' : '<button class="btn pri" data-ok>ยืนยันการนำเข้า</button>') : '<b style="color:#1f6b4f">✓ แก้ไขแล้ว จะนำเข้า</b>'}<button class="btn" data-ed>${x.edited ? 'แก้ไขอีกครั้ง' : 'แก้ไขข้อมูลก่อนนำเข้า'}</button>${x.edited ? '<button class="btn" data-rs>คืนค่าตามไฟล์</button>' : ''}</div>`}</li>`;
  const DIFF = FIELDS.map(x => x[0]).filter(k => k !== 'no');
  const diffs = x => DIFF.filter(k => x.data[k] !== undefined && String(x.data[k]) !== String(x.old[k] ?? ''));
  const shown = (k, v) => v === '' || v == null ? '(ว่าง)' : k === 'acquired' ? thDate(v) : k === 'price' ? money(v) : v;
  const dupHtml = (inFile, dups, already, skip) => {
    const ch = dups.map(x => [x, diffs(x)]), n = ch.filter(x => x[1].length).length, mark = ok => `<b style="color:${ok ? '#1f6b4f' : 'var(--bad)'}">${ok ? '✓' : '!'}</b>`;
    return `<div style="border:1px solid var(--line);border-radius:8px;padding:12px 14px;margin:0 0 14px"><h3 style="font-size:1rem;margin:0 0 6px">ตรวจเลขที่ครุภัณฑ์ซ้ำ</h3>
    <div>${mark(!inFile)} ซ้ำกันเองในไฟล์: <b>${inFile.toLocaleString()}</b> แถว${inFile ? ' (ต้องแก้ไขในรายการแถวที่มีปัญหาด้านล่าง)' : ''}</div>
    <div>${mark(!dups.length)} ซ้ำกับข้อมูลเดิมในระบบ: <b>${dups.length.toLocaleString()}</b> รายการ${dups.length ? ` ข้อมูลต่างจากเดิม ${n.toLocaleString()} รายการ · ${skip ? 'จะข้ามทั้งหมด' : $('#dup').value === 'fill' ? 'จะเติมเฉพาะช่องที่ยังว่าง' : 'จะใช้ข้อมูลจาก Excel ทับ'} (เปลี่ยนได้ที่ขั้นที่ 4)` : ''}</div>
    <div>${mark(!already.length)} ข้อมูลเดิมในระบบซ้ำกันเอง: <b>${already.length.toLocaleString()}</b> เลข${already.length ? ` เช่น ${esc(already.slice(0, 5).map(g => g[0].no).join(', '))} <button class="btn" id="seedup">ดูในหน้ารายการ</button>` : ''}</div>
    ${dups.length ? `<details style="margin-top:8px"><summary>ดูรายการที่ซ้ำกับข้อมูลเดิม</summary><div class="tbl" style="max-height:380px;overflow:auto;margin-top:8px"><table><thead><tr><th class="n">แถว</th><th>เลขที่ครุภัณฑ์</th><th>ในระบบ → ในไฟล์</th><th></th></tr></thead><tbody>${ch.sort((a, b) => b[1].length - a[1].length).slice(0, 300).map(([x, d]) => `<tr><td class="n">${x.line}</td><td class="no mono">${esc(x.data.no)}</td><td class="small">${d.length ? d.map(k => `${LABEL[k]}: ${esc(shown(k, x.old[k]))} → <b>${esc(shown(k, x.data[k]))}</b>`).join('<br>') : '<span class="soft">ข้อมูลตรงกัน</span>'}</td><td class="n"><button class="btn" data-dl="${x.line}">แก้ไขแถวนี้</button></td></tr>`).join('')}</tbody></table></div>${dups.length > 300 ? `<p class="soft small">แสดง 300 จาก ${dups.length.toLocaleString()} รายการ</p>` : ''}</details>` : ''}</div>`;
  };
  // ชนิดหนึ่งอยู่ได้ประเภทเดียว ถ้าในไฟล์ขัดกัน ต้องบอกก่อนว่าจะใช้ประเภทใด
  const kindHtml = (ready, skip) => {
    const parent = new Map(S.lookups.kinds.filter(k => k.parent).map(k => [k.name, k.parent])), have = new Set(S.assets.map(a => noKey(a.no))), hit = [];
    ready.forEach(({ line, data: d }) => { if (!d.kind || (skip && have.has(noKey(d.no)))) return; if (!parent.has(d.kind)) { if (d.category) parent.set(d.kind, d.category); } else if (d.category && d.category !== parent.get(d.kind)) hit.push([line, d]); });
    return hit.length ? `<details class="note warn"><summary>ประเภทกับชนิดไม่ตรงกัน ${hit.length.toLocaleString()} แถว ระบบจะใช้ประเภทตามชนิด</summary><ul class="small">${hit.slice(0, 100).map(([l, d]) => `<li>แถว ${l} ${esc(d.no)}: ชนิด "${esc(d.kind)}" อยู่ใน "${esc(parent.get(d.kind))}" แต่ในไฟล์เป็น "${esc(d.category)}"</li>`).join('')}</ul></details>` : '';
  };
  const orderHtml = (ready, skip) => {
    const have = new Set(S.assets.map(a => noKey(a.no))), add = ready.filter(x => !have.has(noKey(x.data.no)));
    if (!add.length) return '';
    const all = [...S.assets, ...add.map(x => x.data)].sort(by(SORTS.std)), at = new Map(all.map((a, i) => [a, i + 1]));
    return `<details style="margin:0 0 14px"><summary>ดูลำดับหลังนำเข้า (เรียง ${sortText('std')})</summary><div class="tbl" style="margin-top:8px"><table><thead><tr><th class="n">ลำดับที่ใหม่</th><th class="n">ปี</th><th>เลขที่ครุภัณฑ์</th><th>ประเภท</th><th>ชนิด</th><th>รายการ</th></tr></thead><tbody>${add.slice(0, 20).map(({ data: a }) => `<tr><td class="n">${at.get(a)}</td><td class="n">${yearOf(a) === 9999 ? '–' : yearOf(a)}</td><td class="no mono">${esc(a.no)}</td><td>${esc(a.category)}</td><td>${esc(a.kind)}</td><td>${esc(a.name)}</td></tr>`).join('')}</tbody></table></div>${add.length > 20 ? `<p class="soft small">แสดง 20 รายการแรกจาก ${add.length.toLocaleString()}</p>` : ''}</details>`;
  };
  const check = () => {
    if (map.no === undefined) { $('#chk').innerHTML = '<p class="note warn">กรุณาจับคู่คอลัมน์ "เลขที่ครุภัณฑ์" ก่อน</p>'; return; }
    const { ready, issues, dup, fresh, dups } = build(), inFile = issues.filter(x => x.pr.some(p => /ซ้ำกับแถว/.test(p.msg))).length, already = dupGroups(), wait = issues.filter(held), can = wait.filter(x => !x.fatal), y = scrollY, skip = $('#dup').value === 'skip', n = ready.length - (skip ? dup : 0);
    $('#chk').innerHTML = `<div class="card"><h2>5. ตรวจก่อนนำเข้า</h2><p>พร้อมนำเข้า <b>${(ready.length - dup).toLocaleString()}</b> รายการใหม่${dup ? ` · มีในระบบแล้ว <b>${dup.toLocaleString()}</b> รายการ${skip ? ' (จะข้าม)' : ''}` : ''}</p>
    ${dupHtml(inFile, dups, already, skip)}${kindHtml(ready, skip)}${orderHtml(ready, skip)}
    ${fresh.length ? `<p>จะเพิ่มในหน้าตั้งค่าให้อัตโนมัติ:</p><ul class="small">${fresh.map(([t, v]) => `<li>${t} ${v.length} รายการ: ${esc(v.slice(0, 12).join(', '))}${v.length > 12 ? ' …' : ''}</li>`).join('')}</ul>` : ''}
    ${issues.length ? `<div style="margin:16px 0"><h3 style="font-size:1rem;margin:0 0 6px">แถวที่มีปัญหา ${issues.length.toLocaleString()} แถว · รอยืนยันหรือแก้ไข <span id="nwait">${wait.length.toLocaleString()}</span> แถว</h3>
    ${can.length > 1 ? `<p><button class="btn" id="okall">ยืนยันการนำเข้าทั้งหมดที่ยืนยันได้ (${can.length.toLocaleString()} แถว)</button></p>` : ''}
    <ul style="margin:0;padding:0" id="iss">${issues.slice(0, issShown).map(issueHtml).join('')}</ul>${issues.length > issShown ? `<button class="btn" id="imore">แสดงเพิ่ม (เหลือ ${issues.length - issShown})</button>` : ''}</div>` : ''}
    ${['kinds', 'categories', 'sources', 'depts', 'statuses', 'persons'].map(k => `<datalist id="dl-${k}">${S.lookups[k].map(x => `<option value="${esc(x.name)}">`).join('')}</datalist>`).join('')}
    ${wait.length ? `<p class="note warn">อีก ${wait.length.toLocaleString()} แถวยังไม่ได้ยืนยันหรือแก้ไข จะยังไม่ถูกนำเข้าในรอบนี้</p>` : ''}
    <button class="btn pri" id="doimp" ${n ? '' : 'disabled'}>นำเข้า ${n.toLocaleString()} รายการ</button></div>`;
    scrollTo(0, y);
    const rowOf = new Map(issues.map(x => [x.line, x]));
    if ($('#seedup')) $('#seedup').onclick = () => { S.filter = { status: '*', flag: 'dup' }; S.q = ''; location.hash = '#/list'; };
    $$('[data-dl]').forEach(b => b.onclick = () => { editing = +b.dataset.dl; issShown = Math.max(issShown, 9999); check(); const t = $('[data-ef] [name=no]'); if (t) { t.scrollIntoView({ block: 'center' }); t.focus(); } });
    if ($('#okall')) $('#okall').onclick = () => { can.forEach(x => okay.add(x.sig)); check(); };
    if ($('#imore')) $('#imore').onclick = () => { issShown += 100; check(); };
    $$('#iss > li').forEach(li => {
      const x = rowOf.get(+li.dataset.line), on = (s, f) => { const b = $(s, li); if (b) b.onclick = f; };
      on('[data-ok]', () => { okay.add(x.sig); check(); }); on('[data-un]', () => { okay.delete(x.sig); check(); });
      on('[data-ed]', () => { editing = x.line; check(); const bad = x.pr[0] && $(`[data-ef] [name="${x.pr[0].k}"]`); if (bad) bad.focus(); });
      on('[data-rs]', () => { delete fix[x.line]; check(); }); on('[data-ec]', () => { editing = 0; check(); });
      const form = $('[data-ef]', li); if (!form) return; const f = form.elements;
      f.acquired.onchange = () => { let v = f.acquired.value; if (+v.slice(0, 4) > 2400) f.acquired.value = v = isoDate(+v.slice(0, 4), +v.slice(5, 7), +v.slice(8)); $('[data-dh]', form).textContent = fullDate(v); };
      form.onsubmit = ev => {
        ev.preventDefault(); const e = { ...(fix[x.line] || {}) }, stop = m => { $('[data-ee]', form).textContent = m; $('[data-ee]', form).hidden = false; };
        for (const [k] of FIELDS) {
          let v = f[k].value.trim(); if (k === 'no') v = normNo(v); else if (k === 'year') v = arab(v); else if (v !== '' && (k === 'price' || k === 'life')) v = +v;
          if (k === 'year' && v && !/^25\d\d$/.test(v)) return stop('ปีงบประมาณต้องเป็น พ.ศ. 4 หลัก เช่น 2569');
          if (String(v) !== String(x.data[k] ?? '') || x.pr.some(p => p.k === k && !p.fatal)) e[k] = v; // เก็บเฉพาะช่องที่แก้หรือช่องที่มีปัญหา
        }
        if (!e.no && !x.data.no) return stop('กรุณาใส่เลขที่ครุภัณฑ์');
        const save = () => { if (Object.keys(e).length) fix[x.line] = e; editing = 0; check(); };
        // ในไฟล์ไม่มีเลข แต่ผู้ใช้ใส่เลขเอง: ต้องยืนยันว่าเป็นเลขจริงหรือเลขชั่วคราว
        if (x.fileNo || !e.no || isTemp(e.no) || !/^[0-9A-Za-z][0-9A-Za-z\-/.]*$/.test(e.no)) return save();
        ask('ยืนยันเลขที่ครุภัณฑ์', `<p>แถว ${x.line} ในไฟล์ไม่มีเลขที่ครุภัณฑ์ และใส่เลขนี้เอง</p><p class="mono" style="font-size:1.3rem;margin:8px 0">${esc(e.no)}</p><p class="soft small" style="margin:0">เลขที่ครุภัณฑ์ใช้ทำป้าย QR และบาร์โค้ด ถ้ายังไม่ใช่เลขจริง ให้เลือกเลขชั่วคราว ระบบจะติดป้าย "เลขชั่วคราว" และกรองหาได้ภายหลัง</p>`,
          [['real', '<b>เป็นเลขจริง</b>&nbsp;ใช้ทำป้ายได้เลย', 'pri'], ['temp', `<span><b>เป็นเลขชั่วคราว</b> เก็บเป็น <span class="mono">${esc(asTemp(e.no))}</span> ไว้ตรวจสอบก่อนได้เลขจริง</span>`]])
          .then(v => { if (!v) { f.no.focus(); return; } if (v === 'temp') e.no = asTemp(e.no); save(); });
      };
      const tb = $('[data-tmp]', form); if (tb) tb.onclick = () => { f.no.value = nextTemp(Object.values(fix).map(y => y.no).filter(Boolean)); f.no.style.border = ''; };
    });
    $('#doimp').onclick = e => busy(e.target, async () => {
      if (editing) throw new Error(`แถว ${editing} ยังแก้ไขค้างอยู่ กรุณากดบันทึกการแก้ไขหรือยกเลิกก่อน`);
      if (map.acquired !== undefined) {
        if (!outFmt || Object.entries(dfmt).some(([, x]) => !okParts(x.p))) throw new Error('ขั้นที่ 3: แต่ละแบบต้องมีวันที่ เดือน และปี อย่างละหนึ่งส่วน');
        const cur = fmtOf(S.dateFmt); if (outFmt !== cur.p + '|' + cur.st) {
          if (S.dateFmt === undefined) throw new Error('การเปลี่ยนรูปแบบวันที่ต้องอัปเดต script.gs ก่อน ไปที่ ตั้งค่า → ฐานข้อมูล'); // สคริปต์รุ่นเก่าไม่รู้จักค่านี้
          await api('saveMeta', { dateFmt: outFmt });
        }
      }
      const before = S.assets.length, r = await api('importAssets', { rows: ready, dupMode: $('#dup').value }); await load();
      // ตรวจหลังนำเข้าจากข้อมูลที่อ่านกลับมาจากฐานข้อมูลจริง
      const keys = new Set(S.assets.map(a => noKey(a.no))), lost = ready.filter(x => !keys.has(noKey(x.data.no))), after = dupGroups(), sumOk = S.assets.length === before + r.added;
      const line = (ok, t) => `<div><b style="color:${ok ? '#1f6b4f' : 'var(--bad)'}">${ok ? '✓' : '!'}</b> ${t}</div>`;
      const miss = S.assets.filter(a => missing(a).length).length; opt = { dup: $('#dup').value, dst: $('#dst').value, fy: $('#fy').checked };
      $('#im').innerHTML = `<div class="card"><h2>นำเข้าเสร็จแล้ว</h2><p>เพิ่มใหม่ <b>${r.added.toLocaleString()}</b> · ปรับปรุง <b>${r.updated}</b> · ข้าม <b>${r.skipped}</b>${r.errors.length ? ` · ไม่สำเร็จ <b>${r.errors.length}</b>` : ''}</p>${r.errors.length ? `<ul class="small">${r.errors.slice(0, 100).map(x => `<li>แถว ${esc(x.line)}: ${esc(x.error)}</li>`).join('')}</ul>` : ''}
      <div style="border:1px solid var(--line);border-radius:8px;padding:12px 14px;margin:0 0 14px"><h3 style="font-size:1rem;margin:0 0 6px">ตรวจสอบหลังนำเข้า</h3>
      ${line(sumOk, `จำนวนในระบบ: เดิม ${before.toLocaleString()} + ใหม่ ${r.added.toLocaleString()} = ${S.assets.length.toLocaleString()} รายการ${sumOk ? '' : ' (ไม่ตรงกัน อาจมีผู้อื่นบันทึกพร้อมกัน)'}`)}
      ${line(!lost.length, lost.length ? `ไม่พบในระบบ ${lost.length} แถว: ${lost.slice(0, 20).map(x => x.line).join(', ')}` : 'ทุกแถวที่นำเข้าอยู่ในระบบแล้ว')}
      ${line(!after.length, after.length ? `เลขที่ครุภัณฑ์ซ้ำ ${after.length} เลข: ${esc(after.slice(0, 10).map(g => g[0].no).join(', '))} <button class="btn" id="seedup2">ดูในหน้ารายการ</button>` : 'ไม่มีเลขที่ครุภัณฑ์ซ้ำทั้งข้อมูลเดิมและใหม่')}
      ${line(true, `เรียงลำดับใหม่ทั้งทะเบียนแล้ว: ${sortText('std')}`)}</div>
      ${wait.length ? `<p class="note warn">ยังไม่ได้นำเข้า ${wait.length.toLocaleString()} แถว: แถวที่ ${wait.slice(0, 30).map(x => x.line).join(', ')}${wait.length > 30 ? ' …' : ''}</p>` : ''}
      <div class="row">${wait.length ? '<button class="btn pri" id="gb">กลับไปจัดการแถวที่เหลือ</button>' : ''}<button class="btn ${wait.length ? '' : 'pri'}" id="gm">ดูรายการที่ข้อมูลยังไม่ครบ (${miss.toLocaleString()})</button></div></div>`;
      $('#gm').onclick = () => { S.filter = { status: '*', flag: 'miss' }; S.q = ''; location.hash = '#/list'; };
      if ($('#seedup2')) $('#seedup2').onclick = () => { S.filter = { status: '*', flag: 'dup' }; S.q = ''; location.hash = '#/list'; };
      if ($('#gb')) $('#gb').onclick = () => { opt.dup = 'skip'; draw(sheetName); $('#chk').scrollIntoView(); };
    });
  };
}

// ---------- จัดการข้อมูล: สำรอง นำกลับ เริ่มใหม่ ----------
const BKEY = 'krupan-backup';
async function saveBackupFile(tables, at, fmt = S.dateFmt) {
  await loadLib('lib/xlsx.full.min.js');
  const { p, st } = fmtOf(fmt), f = p + '|' + st, wb = XLSX.utils.book_new(), add = (name, rows) => { const ws = XLSX.utils.aoa_to_sheet(rows); ws['!cols'] = rows[0].map(() => ({ wch: 22 })); XLSX.utils.book_append_sheet(wb, ws, name); };
  const str = v => v === undefined || v === null ? '' : v;
  add('ครุภัณฑ์', [['ลำดับที่', ...FIELDS.map(x => x[1]), 'รหัสระบบ', 'แก้ไขล่าสุด', 'แก้ไขโดย'], ...tables.assets.map(a => [a.seq, ...FIELDS.map(([k]) => k === 'acquired' ? thDate(a.acquired, f) : str(a[k])), str(a.id), str(a.updatedAt), str(a.updatedBy)])]);
  Object.entries(LOOK).forEach(([k, [t]]) => add('ตั้งค่า ' + t, [['รหัส', 'ชื่อ', 'อยู่ในประเภท', 'ข้อมูลเพิ่มเติม'], ...tables[k].map(x => [str(x.id), str(x.name), str(x.parent), str(x.extra)])]));
  add('ข้อมูลสำรอง', [['หัวข้อ', 'ค่า'], ['ชนิดไฟล์', BKEY], ['รูปแบบวันที่', f], ['สำรองเมื่อ', at], ['จำนวนครุภัณฑ์', tables.assets.length], ['คำเตือน', 'อย่าลบแท็บนี้ ระบบใช้ตรวจไฟล์ตอนนำกลับ']]);
  const d = new Date(at), z = n => String(n).padStart(2, '0');
  XLSX.writeFile(wb, `สำรองครุภัณฑ์_${d.getFullYear() + 543}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}.xlsx`);
}
async function readBackupFile(file) {
  await loadLib('lib/xlsx.full.min.js');
  const wb = XLSX.read(await file.arrayBuffer()), rows = n => wb.Sheets[n] ? XLSX.utils.sheet_to_json(wb.Sheets[n], { defval: '', raw: true }) : null;
  const info = Object.fromEntries((rows('ข้อมูลสำรอง') || []).map(r => [r['หัวข้อ'], r['ค่า']])), list = rows('ครุภัณฑ์');
  if (info['ชนิดไฟล์'] !== BKEY || !list) throw new Error('ไฟล์นี้ไม่ใช่ไฟล์สำรองของระบบ ถ้าเป็นไฟล์ Excel ทั่วไป ให้ใช้เมนู "นำเข้า Excel"');
  const { p } = fmtOf(info['รูปแบบวันที่']), bad = [];
  const tables = { assets: list.map((r, i) => {
    const a = { seq: r['ลำดับที่'], id: String(r['รหัสระบบ'] ?? ''), updatedAt: String(r['แก้ไขล่าสุด'] ?? ''), updatedBy: String(r['แก้ไขโดย'] ?? '') };
    FIELDS.forEach(([k, l]) => { a[k] = typeof r[l] === 'number' && !['price', 'life'].includes(k) ? (k === 'acquired' ? r[l] : String(r[l])) : r[l] ?? ''; });
    if (a.acquired !== '') { const x = splitDate(a.acquired), iso = x && (x.ser ? readSerial(x.ser) : readParts(x.t, p)); if (!iso) bad.push(`แถว ${i + 2}: ${a.acquired}`); a.acquired = iso || ''; }
    return a;
  }).filter(a => a.no !== '') };
  if (bad.length) throw new Error('อ่านวันที่ในไฟล์สำรองไม่ได้ ' + bad.length + ' แถว เช่น ' + bad.slice(0, 3).join(', '));
  Object.entries(LOOK).forEach(([k, [t]]) => { const r = rows('ตั้งค่า ' + t); if (!r) throw new Error('ไฟล์สำรองขาดแท็บ "ตั้งค่า ' + t + '"'); tables[k] = r.map(x => ({ id: String(x['รหัส'] ?? ''), name: String(x['ชื่อ'] ?? ''), parent: String(x['อยู่ในประเภท'] ?? ''), extra: String(x['ข้อมูลเพิ่มเติม'] ?? '') })); });
  return { tables, at: info['สำรองเมื่อ'] };
}
async function sData() {
  $('#st').innerHTML = '<p class="soft">กำลังโหลด…</p>';
  let list;
  try { list = await api('backupList'); } catch (e) {
    if (location.hash.includes('settings/data')) $('#st').innerHTML = /ไม่รู้จักคำสั่ง/.test(e.message) ? `<div class="card"><p class="note warn">เมนูนี้ต้องใช้ script.gs รุ่น ${SCRIPT_VERSION}</p><a class="btn pri" href="#/settings/database">ไปหน้าอัปเดตสคริปต์</a></div>` : `<p class="note bad">${esc(e.message)}</p>`;
    return;
  }
  if (!/settings\/data$/.test(location.hash)) return;
  const n = S.assets.length;
  $('#st').innerHTML = `<div class="card"><h2>สำรองข้อมูล</h2><p class="soft">เก็บรายการครุภัณฑ์และรายการตั้งค่าทั้งหมด ไว้ในระบบและดาวน์โหลดเป็น Excel พร้อมกัน (ไม่รวมบัญชีผู้ใช้)</p>
  <div class="row"><label class="f" style="flex:1;min-width:220px"><span>หมายเหตุ</span><input id="bn" placeholder="เช่น ก่อนตรวจนับประจำปี"></label><button class="btn pri" id="bk" style="align-self:end">สำรอง ${n.toLocaleString()} รายการ</button></div></div>
  <div class="card"><h2>นำข้อมูลกลับมา</h2><p class="soft">ข้อมูลปัจจุบันจะถูกแทนที่ทั้งหมดด้วยชุดที่เลือก โดยระบบสำรองของปัจจุบันไว้ให้ก่อนเสมอ</p>
  <div class="tbl"><table><thead><tr><th>เวลา</th><th>หมายเหตุ</th><th class="n">ครุภัณฑ์</th><th></th></tr></thead><tbody>${list.map(b => `<tr><td>${thTime(b.at)}<div class="soft small">${esc(b.by)}</div></td><td>${esc(b.note)}${b.auto ? '<div class="soft small">สำรองอัตโนมัติ</div>' : ''}</td><td class="n">${Number(b.count).toLocaleString()}</td><td class="n"><button class="btn" data-r="${b.id}">นำกลับมา</button> <button class="btn" data-x="${b.id}">ดาวน์โหลด Excel</button> <button class="btn bad" data-k="${b.id}">ลบ</button></td></tr>`).join('') || '<tr><td colspan="4" class="soft">ยังไม่มีข้อมูลสำรองในระบบ</td></tr>'}</tbody></table></div>
  <label class="f" style="margin-top:16px"><span>หรือนำกลับจากไฟล์ Excel ที่สำรองไว้</span><input type="file" id="bf" accept=".xlsx"></label><p class="soft small" style="margin-bottom:0">ระบบเก็บชุดที่สำรองเองได้ 20 ชุด และชุดอัตโนมัติล่าสุด 5 ชุด</p></div>
  <form class="card" id="dfm"><h2>รูปแบบวันที่ที่ระบบแสดงและส่งออก</h2>${outFmtHtml(S.dateFmt)}<button class="btn pri" style="margin-top:12px">บันทึกรูปแบบ</button></form>
  <form class="card" id="cl"><h2>เริ่มนำเข้าใหม่</h2><p class="note bad">ลบครุภัณฑ์ทั้งหมด ${n.toLocaleString()} รายการออกจากระบบ ระบบจะสำรองไว้ให้ก่อนลบ</p>
  <label class="check"><input type="checkbox" name="lk">ลบรายการตั้งค่าด้วย (ปีงบประมาณ ประเภท ชนิด แหล่งที่มา ส่วนงาน ผู้รับผิดชอบ)</label>
  <label class="f"><span>พิมพ์ว่า "ลบทั้งหมด" เพื่อยืนยัน</span><input name="c" autocomplete="off"></label><button class="btn bad" style="margin-top:12px">ลบของเดิม แล้วไปหน้านำเข้า Excel</button></form>`;
  const find = id => list.find(b => b.id === id), done = async c => { await load(); S.sel.clear(); LJ.ids.clear(); resetLJ(); toast(`นำข้อมูลกลับมาแล้ว ${c} รายการ`); sData(); };
  $('#bk').onclick = e => busy(e.target, async () => { const b = await api('backupNow', { note: $('#bn').value }); await saveBackupFile(await api('backupGet', { id: b.id }), b.at); toast('สำรองไว้ในระบบและดาวน์โหลด Excel แล้ว'); sData(); });
  $$('[data-x]').forEach(x => x.onclick = () => busy(x, async () => saveBackupFile(await api('backupGet', { id: x.dataset.x }), find(x.dataset.x).at)));
  $$('[data-r]').forEach(x => x.onclick = () => { const b = find(x.dataset.r); if (confirm(`แทนที่ข้อมูลปัจจุบัน ${n} รายการ ด้วยข้อมูลสำรอง ${thTime(b.at)} (${b.count} รายการ)?`)) busy(x, async () => done((await api('restore', { id: b.id })).count)); });
  $$('[data-k]').forEach(x => x.onclick = () => { if (confirm(`ลบข้อมูลสำรอง ${thTime(find(x.dataset.k).at)} ถาวร?`)) busy(x, async () => { await api('backupDelete', { id: x.dataset.k }); sData(); }); });
  $('#bf').onchange = async ev => {
    const file = ev.target.files[0]; if (!file) return;
    try { const b = await readBackupFile(file); if (confirm(`แทนที่ข้อมูลปัจจุบัน ${n} รายการ ด้วยข้อมูลในไฟล์ (${b.tables.assets.length} รายการ)?`)) { toast('กำลังนำข้อมูลกลับมา…'); await done((await api('restore', { tables: b.tables })).count); } } catch (e) { toast(e.message, true); }
    if ($('#bf')) $('#bf').value = '';
  };
  let fmt = ''; bindOutFmt(v => { fmt = v; });
  $('#dfm').onsubmit = ev => { ev.preventDefault(); busy($('.pri', ev.target), async () => { if (!fmt) throw new Error('ต้องมีวันที่ เดือน และปี อย่างละหนึ่งส่วน'); await api('saveMeta', { dateFmt: fmt }); S.dateFmt = fmt; toast('บันทึกรูปแบบวันที่แล้ว'); }); };
  $('#cl').onsubmit = ev => {
    ev.preventDefault(); const f = ev.target.elements;
    busy($('.bad.btn', ev.target), async () => {
      if (f.c.value.trim() !== 'ลบทั้งหมด') throw new Error('พิมพ์คำว่า "ลบทั้งหมด" ให้ตรงก่อน');
      const r = await api('clearAssets', { confirm: 'ลบทั้งหมด', lookups: f.lk.checked }); await load(); S.sel.clear(); LJ.ids.clear(); resetLJ();
      toast(`ลบแล้ว ${r.removed} รายการ และสำรองไว้ให้แล้ว`); location.hash = '#/settings/import';
    });
  };
}

// ---------- ฐานข้อมูลและการย้าย ----------
async function sDatabase() {
  let i; $('#st').innerHTML = '<p class="soft">กำลังโหลด…</p>';
  try { i = await api('dbInfo'); } catch (e) { $('#st').innerHTML = `<p class="note bad">${esc(e.message)}</p>`; return; }
  if (!location.hash.includes('settings/database')) return;
  $('#st').innerHTML = `<form class="card row" id="of"><label class="f" style="flex:1;min-width:220px"><span>ชื่อหน่วยงาน (แสดงบนป้าย)</span><input name="o" value="${esc(S.orgName)}"></label><button class="btn pri" style="align-self:end">บันทึก</button></form>
  <div class="card"><h2>ฐานข้อมูลที่ใช้อยู่ (เดิม)</h2><p><b>เส้นทาง Google Sheet</b> <a href="${esc(i.sheetUrl)}" target="_blank" rel="noopener">เปิดชีต</a><span class="url">${esc(i.sheetUrl)}</span></p><p><b>ลิงก์ Deploy</b><span class="url">${esc(apiUrl)}</span></p>
  ${apiUrl !== BASE ? '<p class="note warn">ลิงก์นี้ยังไม่ตรงกับไฟล์ config.js บน GitHub ระบบใช้งานได้ตามปกติ แต่ควรแก้ config.js ให้เป็นลิงก์ด้านบน</p>' : ''}
  ${i.migrations.length ? `<details><summary>ประวัติการย้ายฐาน ${i.migrations.length} ครั้ง</summary>${i.migrations.map(m => `<p class="small">${thTime(m.at)} โดย ${esc(m.by)}<span class="url">${esc(m.sheetUrl)}</span><span class="url">${esc(m.api)}</span></p>`).join('')}</details>` : ''}</div>
  <div class="card"><h2>อัปเดตสคริปต์ของฐานที่ใช้อยู่</h2>${i.version === SCRIPT_VERSION ? `<p class="soft">สคริปต์เป็นรุ่นล่าสุดแล้ว (${esc(i.version)})</p>` : `<p class="note warn">สคริปต์ใน Apps Script เป็นรุ่น ${esc(i.version)} ต้องอัปเดตเป็นรุ่น ${SCRIPT_VERSION}</p>`}
  <p class="soft small">คัดลอกแล้ววางทับโค้ดเดิมทั้งหมดใน Apps Script บันทึก จากนั้นไปที่ ทำให้ใช้งานได้ → จัดการการทำให้ใช้งานได้ → ไอคอนดินสอ → เวอร์ชันใหม่ ข้อมูลในชีตไม่เปลี่ยน</p><div class="row"><button class="btn" id="ucp">คัดลอก script.gs รุ่นล่าสุด</button><button class="btn" id="udl">ดาวน์โหลด</button></div></div>
  <div class="card"><h2>ย้ายไปฐานข้อมูลใหม่</h2><p class="soft">คัดลอกข้อมูลทั้งหมดไปชีตใหม่ รวมการตั้งค่า ผู้ใช้ และประวัติ ชีตเดิมจะยังอยู่ครบเป็นข้อมูลสำรอง</p><ol class="steps">
  <li><label class="f"><span>เส้นทาง Google Sheet ใหม่</span><input id="ns" placeholder="https://docs.google.com/spreadsheets/d/…"><small>สร้างชีตเปล่าใหม่ แล้ววางลิงก์ที่นี่</small></label></li>
  <li><b>คัดลอก script.gs สำหรับชีตใหม่</b><div class="row" style="margin:6px 0"><button class="btn" id="cp">คัดลอก script.gs</button><button class="btn" id="dl">ดาวน์โหลด</button></div><small class="soft">ในชีตใหม่ไปที่ ส่วนขยาย → Apps Script วางทับโค้ดเดิมทั้งหมด แล้วบันทึก จากนั้นกด ทำให้ใช้งานได้ → การทำให้ใช้งานได้รายการใหม่ → เว็บแอป ตั้งเรียกใช้ในฐานะ "ฉัน" และผู้มีสิทธิ์เข้าถึง "ทุกคน"</small></li>
  <li><label class="f"><span>ลิงก์ Deploy ใหม่</span><input id="nd" placeholder="https://script.google.com/macros/s/…/exec"></label></li>
  <li><button class="btn pri" id="mv">สร้างฐานข้อมูลใหม่และย้ายข้อมูล</button><ul class="prog" id="pg" aria-live="polite"></ul></li></ol></div>`;
  $('#of').onsubmit = ev => { ev.preventDefault(); busy($('button', ev.target), async () => { await api('saveMeta', { orgName: ev.target.o.value }); await load(); vSettings('database'); toast('บันทึกแล้ว'); }); };
  const txt = () => { const id = sheetIdOf($('#ns').value); if (!id) throw new Error('กรุณาวางลิงก์ Google Sheet ใหม่ในข้อ 1 ก่อน'); if (id === i.sheetId) throw new Error('นี่คือชีตเดิม กรุณาใช้ชีตใหม่'); return scriptText(id); };
  $('#cp').onclick = e => busy(e.target, async () => { await copyText(await txt()); toast('คัดลอกแล้ว นำไปวางใน Apps Script ของชีตใหม่'); });
  $('#dl').onclick = e => busy(e.target, async () => download('script.gs.txt', await txt()));
  $('#ucp').onclick = e => busy(e.target, async () => { await copyText(await scriptText(i.sheetId)); toast('คัดลอกแล้ว นำไปวางทับใน Apps Script เดิม'); });
  $('#udl').onclick = e => busy(e.target, async () => download('script.gs.txt', await scriptText(i.sheetId)));
  $('#mv').onclick = e => {
    const id = sheetIdOf($('#ns').value), url = $('#nd').value.trim(), key = store.get('key'), pg = $('#pg'); pg.innerHTML = '';
    const step = async (t, fn) => { const li = document.createElement('li'); li.textContent = t + ' …'; pg.append(li); try { const r = await fn(); li.textContent = t + ' ✓'; return r; } catch (er) { li.textContent = t + ' ไม่สำเร็จ: ' + er.message; li.className = 'note bad'; throw er; } };
    busy(e.target, async () => {
      if (!id || id === i.sheetId) throw new Error('ลิงก์ Google Sheet ใหม่ไม่ถูกต้อง หรือเป็นชีตเดิม');
      if (!execOk(url)) throw new Error('ลิงก์ Deploy ใหม่ต้องลงท้ายด้วย /exec');
      if (url === apiUrl) throw new Error('ลิงก์ Deploy ใหม่ซ้ำกับของเดิม');
      if (!confirm('เริ่มย้ายฐานข้อมูล?\nเมื่อเสร็จแล้วทุกเครื่องจะใช้ฐานใหม่ และฐานเดิมจะหยุดรับการแก้ไข')) return;
      await step('ตรวจสอบปลายทาง', async () => {
        const p = await apiTo(url, 'ping', { key });
        if (!p.keyOk) throw new Error('สคริปต์ปลายทางไม่ใช่ชุดที่คัดลอกจากหน้านี้ในเครื่องนี้ กรุณาทำข้อ 2 ใหม่');
        if (p.sheetId !== id) throw new Error('สคริปต์ปลายทางผูกกับชีตอื่น ไม่ตรงกับลิงก์ในข้อ 1');
        if (p.initialized && !p.migrating) throw new Error('ชีตปลายทางมีข้อมูลระบบอยู่แล้ว');
      });
      const ex = await step('อ่านข้อมูลจากฐานเดิม', () => api('exportAll'));
      const t = ex.tables, mig = JSON.stringify([...i.migrations, { at: new Date().toISOString(), by: S.user.name, sheetUrl: i.sheetUrl, api: apiUrl }]);
      t.meta = [...t.meta.filter(m => m.key !== 'migrations'), { key: 'migrations', value: mig }];
      const im = await step('สร้างตารางและคัดลอกข้อมูล', () => apiTo(url, 'importAll', { key, tables: t, username: S.user.username }));
      await step('ตรวจว่าข้อมูลตรงกันทุกช่อง', async () => {
        const back = (await apiTo(url, 'exportAll', { token: im.token })).tables;
        for (const k in t) if (JSON.stringify(t[k]) !== JSON.stringify(back[k])) throw new Error(`ตาราง ${k} ไม่ตรงกัน ระบบยังใช้ฐานเดิมอยู่`);
      });
      await step('สลับทุกเครื่องไปฐานใหม่', () => api('setMoved', { url, rev: ex.rev }));
      setApi(url); store.set('token', im.token);
      try { await apiTo(url, 'finishImport', { token: im.token }); } catch { /* จะปิดเองเมื่อมีการบันทึกครั้งแรก */ }
      await load(); store.set('key', '');
      $('#mv').closest('.card').innerHTML = `<h2>ย้ายฐานข้อมูลเสร็จแล้ว</h2><p>คัดลอกครุภัณฑ์ ${t.assets.length.toLocaleString()} รายการ ป้ายที่ติดไว้แล้วใช้ต่อได้ ผู้ใช้คนอื่นต้องเข้าสู่ระบบใหม่หนึ่งครั้ง</p>
      <p><b>ขั้นสุดท้าย:</b> แก้ไฟล์ config.js บน GitHub ให้เป็นลิงก์นี้ และอย่าลบ Deploy เดิมจนกว่าจะแก้เสร็จ</p><span class="url">${esc(url)}</span><p><a class="btn pri" href="#/list">ไปหน้ารายการ</a></p>`;
    });
  };
}
boot();
