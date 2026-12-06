'use strict';
/* AmeSSIST iPhone版（段階1: 閲覧、段階2: 「＋」で入力して、まとめてMacへ送る）。
   データは、Macの snapshot.py が書き出したJSON（api.build_state(readonly=True)）を1つ読み込み、端末内（IndexedDB）に保存する。
   「今日」と現在時刻は、端末の時計で決める（スナップショットの today は使わない）。
   取消・編集・Done・完了は作らない（Macで行う）。
   入力（段階2）: 「＋」で送信待ちに溜め（端末内。スナップショットとは別の場所）、「送信」で1つのテキストファイルにまとめ、
   共有シート（AirDrop）でMacへ送る。ファイルの形式は、ショートカットの入力ファイルと同じ（PROJECT.md 第5節）。 */

const APP_VER = '段階2 v14';   // v14: 月カレンダーの丸を、午前（上の段）・午後（下の段）に分けた。丸の大きさをそろえた（2026-12-06）。v13: 収支に日付の欄（今日・昨日・日付。送る文字に date: の行。REVIEW.md B-4。2026-11-28）。v12: 定期の説明「Doneは、Macで押します」を「「完了」は、Macで押します」に（表記の統一。2026-11-27）。v11: 就寝に「反映先の日付」と「日付をまたいだ」を追加（入力ファイルは date=反映先、next_day: 1）。v10: 下タブの順を 収支・定期・ToDo・タスク・予定 に。月カレンダーの丸を、予定の色ごとに（重要・くり返し・標準）。「〆 タスクも表示」をオフにすると、縦タイムラインからもタスクを消す。完了したタスクを、縦タイムラインと月カレンダーに薄く残す（データ version 3。Macの api.py の更新と、データの書き出し直しが必要）。v9: ログに「就寝」「起床」を追加（種類は 歩数・起床・就寝・食事・買い物・やったこと の2段並び。共用の style.css に、就寝・起床の色）。v8: 縦タイムラインの線（〆・食事など）を箱の手前に（共用の style.css の変更を反映。コードの変更なし）。v7: 「ログ」ボタンを、文字なし・「＋」と同じ大きさの丸（ノートの絵）に。v6: 「ログ」ボタン（食事・歩数・やったこと・買い物をMacへ送る）。v5: 予定の表示（短い予定は1行、過ぎた予定は薄く、くり返しは薄い紫、重要は黄緑、〆の札のずらし）。v4: タスクの進行中・仕上げ中、「×期限切れ」
const WDJ = '日月火水木金土';
const WDE = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
/* アイコン（Mac版 app.js の ICONS と同じ線画。load=読み込み） */
const ICONS = {
  events: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  tasks: '<path d="M5 21V4M5 4h12l-2.5 4 2.5 4H5"/>',
  todo: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/>',
  recurring: '<path d="M17 2l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3"/>',
  ledger: '<circle cx="12" cy="12" r="9"/><path d="M9 7.5l3 4.5 3-4.5M12 12v5M9.5 12.5h5M9.5 15h5"/>',
  load: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
  log: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',   // えんぴつ（ログ入力）
  send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>',   // 紙飛行機（送信。Mac版の ICONS.send と同じ）
};
const icon = id => `<svg class="pic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[id]}</svg>`;
const tri = d => `<svg class="tri" viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="${d}" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
const TRI_L = 'M7 1.5L2.5 5 7 8.5z', TRI_R = 'M3 1.5L7.5 5 3 8.5z';
/* 下タブ（左から）。ホームはない。最初に開くのは予定 */
const TABS = [['ledger', '収支'], ['recurring', '定期'], ['todo', 'ToDo'], ['tasks', 'タスク'], ['events', '予定']];   // 2026-11-17: 収支・定期・ToDo・タスク・予定（最初に開くのは、いままでどおり予定）
const PRI = { '高': 0, '中': 1, '低': 2 };
const HOR = { '短期': 0, '中期': 1, '長期': 2 };
const VT_HOUR = 60;   // 縦タイムラインの1時間の高さ（px）

let S = null;   // 読み込んだスナップショット
const ui = { page: 'events', selDay: null, calMonth: null, taskDay: null, evTasks: true, cal: false, sheet: null, kind: 'おまかせ' };
try { if (localStorage.getItem('evTasks') === '0') ui.evTasks = false; } catch (e) { /* 覚えられなくても動く */ }

/* ---------- 小さな道具 ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const parseD = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return ymd(d); };
const fmtMD = s => { const d = parseD(s); return `${d.getMonth() + 1}/${d.getDate()}`; };
const fmtMDW = s => `${fmtMD(s)}(${WDJ[parseD(s).getDay()]})`;
const timeOf = s => (s && s.length > 10 ? s.slice(11, 16) : '');
const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const yen = n => Number(n).toLocaleString('ja-JP') + '円';
const signed = n => (n > 0 ? '+' + yen(n) : n < 0 ? '−' + yen(-n) : yen(0));
const TODAY = () => ymd(new Date());                                   // 端末の「今日」
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const dowClass = d => (d === 6 ? 'sat' : d === 0 ? 'sun' : '');
/* 祝日は S.holidays（Macが計算）。日曜と同じ赤。土曜は青 */
const holName = key => ((S && S.holidays) || {})[key] || '';
const dayTone = key => (holName(key) ? 'sun' : dowClass(parseD(key).getDay()));
const itemDay = i => (i.kind === '予定' ? (i.start_at || '').slice(0, 10) : (i.due_date || ''));
const itemTime = i => (i.kind === '予定' ? timeOf(i.start_at) : (i.due_time || ''));
/* 状態: open=未着手 / doing=進行中 / almost=仕上げ中（タスクとToDo）。終わっていないのは、この3つ（Mac版 app.js と同じ） */
const ST_LABEL = { open: '未着手', doing: '進行中', almost: '仕上げ中' };
const inProgress = i => i.status === 'doing' || i.status === 'almost';
const todoSort = (a, b) => ((inProgress(a) ? 0 : 1) - (inProgress(b) ? 0 : 1)) || ((PRI[a.priority] ?? 3) - (PRI[b.priority] ?? 3)) || ((HOR[a.horizon] ?? 3) - (HOR[b.horizon] ?? 3)) || (a.id - b.id);
const live = i => i.status === 'open' || i.status === 'doing' || i.status === 'almost';
const byKind = k => S.items.filter(i => i.kind === k && live(i));
/* 完了したタスク（2026-11-17）。Macが、予定の窓の中に期限がある分だけを S.closed に入れて渡す（データ version 3）。
   予定タブの縦タイムライン・月カレンダーに、薄く出す専用。タスクの一覧・ToDo・期限切れなどは、いままでどおり終わっていないものだけ（S.items）。
   古いデータ（version 2 まで）は S.closed が空なので、完了タスクは出ない（動きは変わらない） */
const doneTasks = () => (S.closed || []).filter(i => i.kind === 'タスク' && i.status === 'done');
/* 予定タブに重ねるタスク（〆）。「〆 タスクも表示」がオフなら、何も出さない。完了したものは、あとに付ける（描画側で薄くする） */
const evTaskItems = () => (ui.evTasks ? S.items.filter(i => i.kind === 'タスク' && live(i)).concat(doneTasks()) : []);
function dayEntries(day) {
  return S.items.filter(i => (i.kind === '予定' || i.kind === 'タスク') && live(i) && itemDay(i) === day)
    .sort((a, b) => (itemTime(a) || '99:99').localeCompare(itemTime(b) || '99:99'));
}
function toast(msg) {
  const t = $('toast'); if (!msg) return;
  t.hidden = true; void t.offsetWidth;
  t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 3500);
}

/* ---------- 保存（IndexedDB。だめなら localStorage） ----------
   1つの入れ物（kv）に、キーで分けて入れる: snapshot=Macのデータ、outbox=送信待ちの入力、lastsent=前回送った入力。
   スナップショットを読み込み直しても、送信待ちには触らない。 */
const DBN = 'amessist-phone', STORE = 'kv', KEY = 'snapshot';
const idb = () => new Promise((res, rej) => {
  const r = indexedDB.open(DBN, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
async function kvPut(key, val) {
  try {
    const d = await idb();
    await new Promise((res, rej) => { const tx = d.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(val, key); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    d.close();
  } catch (e) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e2) { return false; } }
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* 任意 */ }
  return true;
}
async function kvGet(key) {
  try {
    const d = await idb();
    const v = await new Promise((res, rej) => { const q = d.transaction(STORE).objectStore(STORE).get(key); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
    d.close(); if (v !== undefined) return v;
  } catch (e) { /* 次へ */ }
  try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : null; } catch (e) { return null; }
}
const saveSnap = j => kvPut(KEY, j);
const loadSnap = () => kvGet(KEY);

/* ---------- スナップショットの読み込み ---------- */
function validate(j) {
  if (!j || typeof j !== 'object' || Array.isArray(j)) return 'AmeSSISTのiPhone用データではありません';
  if (!j.snapshot || j.snapshot.format !== 'amessist-snapshot') return 'AmeSSISTのiPhone用データではありません（snapshot.py で作ったファイルを選んでください）';
  if (j.snapshot.version > 3) return 'このデータは新しい形式です。アプリを一度閉じて、開き直してください';
  for (const k of ['today', 'generated_at']) if (!j[k]) return 'データが足りません（' + k + '）';
  for (const k of ['items', 'ledger', 'accounts', 'recurring']) if (!Array.isArray(j[k])) return 'データが足りません（' + k + '）';
  return '';
}
async function loadFile(file) {
  let j;
  try { j = JSON.parse(await file.text()); } catch (e) { toast('読み込めませんでした（ファイルの形式が違います）'); return; }
  const why = validate(j); if (why) { toast(why); return; }
  S = j; if (!(await saveSnap(j))) { toast('読み込みました。ただし端末に保存できませんでした'); } else toast(`読み込みました（最終更新 ${stamp(j.generated_at)}）`);
  ui.calMonth = TODAY().slice(0, 7); ui.selDay = TODAY(); ui.taskDay = null; render();
}
const stamp = g => `${g.slice(5, 10).replace('-', '/')} ${g.slice(11, 16)}`;
function ageMin() { const t = Date.parse(S.generated_at); return isNaN(t) ? null : Math.max(0, Math.round((Date.now() - t) / 60000)); }
function ageText() {
  const m = ageMin(); if (m == null) return '';
  return m < 60 ? `${m}分前` : m < 1440 ? `${Math.floor(m / 60)}時間前` : `${Math.floor(m / 1440)}日前`;
}

/* ---------- 入力（段階2）: 送信待ち、ファイルの組み立て、共有 ---------- */
const KINDS = ['おまかせ', '予定', 'タスク', 'ToDo', '定期'];   // 「完了」は廃止（Macの画面のボタンで行う）
const DEF_ACCTS = ['財布', 'Suica', 'PayPay', '銀行'];
let OUT = { pending: [], last: null };   // pending=送信待ち、last={at, items}=前回送った分（1回分だけ残す。送れていなかったときの再送用）
const ID_RE = /^th_\d{14}_\d{4}$/;
const validRec = r => !!r && typeof r === 'object' && ID_RE.test(r.id || '') && !!r.created_at &&
  (r.kind === 'ログ' ? !logErr(r) : r.kind === '収支' ? !!r.item && r.amount > 0 && 'from' in r && 'to' in r && (r.date == null || validDate(r.date)) : typeof r.text === 'string' && !!r.text.trim() && KINDS.includes(r.kind));
const saveOut = async () => { const a = await kvPut('outbox', OUT.pending), b = await kvPut('lastsent', OUT.last); return a && b; };
async function loadOut() {
  const p = await kvGet('outbox'), l = await kvGet('lastsent');
  OUT.pending = Array.isArray(p) ? p.filter(validRec) : [];
  OUT.last = l && Array.isArray(l.items) && l.items.filter(validRec).length ? { at: String(l.at || ''), items: l.items.filter(validRec) } : null;
}
function isoLocal(d) {   // 2026-11-11T09:12:00+09:00（端末の時刻。「明日」「来週」などをMacが解釈する基準になる）
  const o = -d.getTimezoneOffset(), sg = o >= 0 ? '+' : '-', a = Math.abs(o);
  return `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sg}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}
function newId() {   // th_連番（yyyyMMddHHmmss）_乱数4桁。ショートカットと同じ形。Macは id で重複を無視する
  const d = new Date(), base = `th_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}_`;
  const used = new Set(OUT.pending.concat(OUT.last ? OUT.last.items : []).map(r => r.id));
  let id; do { id = base + (1000 + Math.floor(Math.random() * 9000)); } while (used.has(id));
  return id;
}
/* 本文の途中に「id:」で始まる行があると、Macが別の入力の始まりと読むので、先頭に「・」を付ける（ごくまれ） */
const safeBody = t => String(t).replace(/\r\n?/g, '\n').split('\n').map(l => (/^\s*id\s*[:：]/i.test(l) ? '・' + l : l)).join('\n').trim();
const oneLine = t => String(t == null ? '' : t).replace(/\s+/g, ' ').trim();
function logText(r) {   // ログ: 項目ごとに1行（行の配列を返す）。text: は最後（Mac側の読み方。PROJECT.md 第5節）。歩数に time・text はない
  const L = ['id: ' + r.id, 'kind: ログ', 'created_at: ' + r.created_at, 'type: ' + r.type, 'date: ' + r.date];
  if (r.type === '歩数') return L.concat('steps: ' + r.steps);
  if (r.time) L.push('time: ' + r.time);
  if (r.type === '就寝' && r.next_day) L.push('next_day: 1');   // 就寝: date は反映先の日。1 は、時刻がその翌日の時刻（日付をまたいだ）
  if (TIME_TYPES.includes(r.type)) return L;   // 就寝・起床: text なし（日付と時刻だけ）
  if (r.type === '食事') L.push('category: ' + r.category);
  if (r.type === 'やったこと' && r.minutes) L.push('minutes: ' + r.minutes);
  if (r.type === '買い物' && r.place) L.push('place: ' + oneLine(r.place));
  return L.concat('text: ' + safeBody(oneLine(r.text)));
}
const recText = r => (r.kind === 'ログ' ? logText(r) : r.kind === '収支'
  ? ['id: ' + r.id, 'kind: 収支', 'created_at: ' + r.created_at, 'item: ' + r.item, 'amount: ' + r.amount, 'from: ' + r.from, 'to: ' + r.to].concat(r.date ? 'date: ' + r.date : [])
  : ['id: ' + r.id, 'kind: ' + r.kind, 'created_at: ' + r.created_at, 'text: ' + safeBody(r.text)]).join('\n');
const filesText = recs => recs.map(recText).join('\n') + '\n';   // 複数件は、1つのファイルに続けて書く（Macは id: の行で区切って読む）
function logDesc(r) {
  if (r.type === '歩数') return `${fmtMD(r.date)}　${Number(r.steps).toLocaleString('ja-JP')}歩`;
  const day = r.date === TODAY() ? '' : fmtMD(r.date) + ' ';
  if (r.type === '就寝') return `${fmtMD(r.date)}の分　${r.next_day ? '翌 ' : ''}${r.time || '（送った時刻）'}`;   // 反映先の日を、いつも出す
  if (TIME_TYPES.includes(r.type)) return `${day}${r.time || '（送った時刻）'}`;
  return `${day}${r.time || ''}　` + (r.type === '食事' ? `${r.category}　${r.text}` : r.type === 'やったこと' ? r.text + (r.minutes ? `（${r.minutes}分）` : '') : r.text + (r.place ? `（${r.place}）` : ''));
}
const chipOf = r => (r.kind === 'ログ' ? r.type : r.kind);
const describe = r => (r.kind === 'ログ' ? logDesc(r) : r.kind === '収支' ? `${r.date ? fmtMDW(r.date) + '　' : ''}${r.item}　${yen(r.amount)}　${r.from}→${r.to}` : r.text);
/* 収支の日付（2026-11-28。REVIEW.md B-4）: 「今日」「昨日」のボタンと、日付の欄。開くたびに今日から始める。
   ボタンは、欄の日付が今日・昨日のときに色が付く（欄で選んだ日が今日・昨日なら、そのボタンが光る） */
const daysAgo = n => { const d = new Date(); return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n)); };
function ldDaySync() {
  const v = ($('f-date') || {}).value;
  document.querySelectorAll('#shc [data-lday]').forEach(b => b.classList.toggle('on', v === daysAgo(+b.dataset.lday)));
}
const acctNames = () => (S && S.accounts && S.accounts.length ? S.accounts.map(a => a.name) : DEF_ACCTS);

/* 共有シートで、1つのテキストファイルとして渡す（AirDropでMacへ）。user gesture の中で、最初の await より前に呼ぶ */
async function shareRecs(recs) {
  const d = new Date(), name = `th_send_${ymd(d).replace(/-/g, '')}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.txt`;
  const text = filesText(recs), file = new File([text], name, { type: 'text/plain' });
  if (!(navigator.share && navigator.canShare && navigator.canShare({ files: [file] }))) return { r: 'unsupported', text };
  try { await navigator.share({ files: [file] }); return { r: 'ok', text }; }
  catch (e) { return { r: e && e.name === 'AbortError' ? 'cancel' : 'error', text }; }
}
let sending = false;
async function doSend(again) {
  if (sending) return;
  const recs = again ? (OUT.last ? OUT.last.items.slice() : []) : OUT.pending.slice();
  if (!recs.length) return;
  sending = true;
  try {
    const { r, text } = await shareRecs(recs);
    if (r === 'ok') {
      if (again) OUT.last.at = isoLocal(new Date());
      else { const ids = new Set(recs.map(x => x.id)); OUT.last = { at: isoLocal(new Date()), items: recs }; OUT.pending = OUT.pending.filter(x => !ids.has(x.id)); }
      const saved = await saveOut();
      closeSheet(); render();
      toast(saved ? `${recs.length}件を共有しました。Macが動いていれば、取り込まれます` : `${recs.length}件を共有しました（端末への記録に失敗）`);
    } else if (r === 'cancel') toast('送信をやめました（送信待ちは残っています）');
    else if (r === 'unsupported') {
      try { await navigator.clipboard.writeText(text); toast('この環境では共有できないため、文字をコピーしました（送信待ちは残しています）'); }
      catch (e) { toast('この環境では共有できません。ホーム画面のアイコンから開いてください'); }
    } else toast('共有できませんでした（送信待ちは残っています）');
  } finally { sending = false; }
}

/* 追加・送信のシート（画面の上側に出す。iPhoneのキーボードで隠れないように） */
const XICON = '<svg class="tri" viewBox="0 0 10 10" width="12" height="12" aria-hidden="true"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>';
function addHtml() {
  if (ui.page === 'ledger') {
    const ac = acctNames(), opt = (list, sel) => list.map(n => `<option ${n === sel ? 'selected' : ''}>${esc(n)}</option>`).join('');
    return `<h2>収支を追加</h2>
      <label class="sh-l">品目<input id="f-item" data-focus="1" maxlength="60" autocomplete="off" placeholder="例: 昼食"></label>
      <label class="sh-l">金額（円）<input id="f-amt" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="980"></label>
      <div class="sh-l">日付<div class="ld-day"><button type="button" class="sh-k on" data-lday="0">今日</button><button type="button" class="sh-k" data-lday="1">昨日</button><input type="date" id="f-date" value="${TODAY()}" max="${TODAY()}" aria-label="日付"></div></div>
      <div class="sh-two"><label class="sh-l">出金元<select id="f-from">${opt(ac.concat('なし'), ac.includes('財布') ? '財布' : ac[0])}</select></label>
      <label class="sh-l">入金先<select id="f-to">${opt(['なし'].concat(ac), 'なし')}</select></label></div>
      <div class="note">出金元だけ=支出、入金先だけ=収入、両方=移動。</div>
      <div class="hint" id="f-hint"></div>
      <div class="sh-act"><button class="btn" data-sheet-close="1">閉じる</button><button class="btn pri" data-add-go="1">送信待ちに追加</button></div>`;
  }
  return `<h2>入力を追加</h2>
    <div class="sh-kinds" style="--kn:${KINDS.length - 1}" role="group" aria-label="種別">${KINDS.map(k => `<button type="button" class="sh-k ${k === ui.kind ? 'on' : ''}" data-kind="${k}">${k}</button>`).join('')}</div>
    <label class="sh-l">メモ<textarea id="f-text" data-focus="1" rows="4" maxlength="1000" placeholder="例: 来週木曜15時に歯医者"></textarea></label>
    <div class="note">日付や時刻は、文章に書いておくとMacが読み取ります。足りない分は、Macの「要確認」に入ります。完了の報告は、Macのボタンで行います。</div>
    <div class="hint" id="f-hint"></div>
    <div class="sh-act"><button class="btn" data-sheet-close="1">閉じる</button><button class="btn pri" data-add-go="1">送信待ちに追加</button></div>`;
}
/* ---------- ログ入力（歩数・起床・就寝・食事・買い物・やったこと）----------
   入力項目は、Mac版と同じ。検査もMac版と同じ（Macでも、もう一度検査する。登録できなければ、取り込みの履歴に「破棄」と出る）。
   時刻のまるめ（10分刻みなど）はMac側で行う。 */
const LOG_TYPES = ['歩数', '起床', '就寝', '食事', '買い物', 'やったこと'];   // 種類ボタンの並び（2段）
const TIME_TYPES = ['就寝', '起床'];   // 日付と時刻だけ（text なし。1日1件で、入れ直すとMacで書き換わる）
const MEAL_CATS = ['朝', '昼', '夕', '間食'];
const TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d$/;
const validDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && ymd(parseD(d)) === d;
function logErr(r) {   // 登録できない理由（登録できるなら空の文字列）
  if (!LOG_TYPES.includes(r.type)) return '種類が正しくありません';
  if (!validDate(r.date)) return '日付を入力してください';
  if (r.type === '歩数') return /^\d{1,6}$/.test(String(r.steps)) && +r.steps <= 200000 ? '' : '歩数は、0〜200000の数字で入力してください';
  if (r.time && !TIME_RE.test(r.time)) return '時刻は 12:30 の形式で入力してください';
  if (TIME_TYPES.includes(r.type)) return '';
  const t = oneLine(r.text);
  if (r.type === '食事') return !MEAL_CATS.includes(r.category) ? '朝・昼・夕・間食のどれかを選んでください' : !t ? '食べたものを入力してください' : '';
  if (r.type === 'やったこと') {
    if (!t) return 'やったことを入力してください';
    return r.minutes != null && r.minutes !== '' && !(/^\d+$/.test(String(r.minutes)) && +r.minutes >= 1 && +r.minutes <= 1440) ? 'かかった時間（分）は、1〜1440の数字で入力してください' : '';
  }
  return t ? '' : '買ったものを入力してください';
}
const LOGD = { type: '食事', date: '', time: '', category: '朝', text: '', place: '', minutes: '', steps: '', bdate: '', bnd: '' };   // 入力中の値（種類を切り替えても、残す）
const hhmm = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const mealByHour = () => { const h = new Date().getHours(); return h < 10 ? '朝' : h < 15 ? '昼' : h < 21 ? '夕' : '間食'; };   // いまの時刻から、ありそうな区分（変えられる）
/* 就寝の入力の初期値。日の切り替え時刻（Macの day_start_hour。写しに入っていればそれ、なければ4時）より前の時刻なら、前日の分・日付をまたいだ=オン。それ以降は、今日の分・オフ */
function bedDefault() {
  const h = new Date().getHours(), dsh = S && Number.isFinite(+S.day_start_hour) ? +S.day_start_hour : 4;
  return h < dsh ? { bdate: ymd(new Date(Date.now() - 864e5)), bnd: '1' } : { bdate: TODAY(), bnd: '' };
}
function openLog() {
  let k = ''; try { k = localStorage.getItem('logKind') || ''; } catch (e) { /* 次へ */ }
  Object.assign(LOGD, { type: LOG_TYPES.includes(k) ? k : '食事', date: TODAY(), time: hhmm(), category: mealByHour(), text: '', place: '', minutes: '', steps: '' }, bedDefault());
  openSheet('log');
}
function logSnap() {   // 画面の入力欄の値を、LOGD に写す
  document.querySelectorAll('#shc [data-ld]').forEach(el => { LOGD[el.dataset.ld] = el.type === 'checkbox' ? (el.checked ? '1' : '') : el.value; });
}
function logHtml() {
  const ty = LOGD.type, v = k => esc(LOGD[k]);
  const kinds = `<div class="sh-kinds eq" style="--kn:3" role="group" aria-label="ログの種類">${LOG_TYPES.map(k => `<button type="button" class="sh-k ${k === ty ? 'on' : ''}" data-ltype="${k}">${k}</button>`).join('')}</div>`;
  const when = `<div class="sh-two"><label class="sh-l">日付<input type="date" data-ld="date" value="${v('date')}"></label>
    <label class="sh-l">時刻<input type="time" data-ld="time" value="${v('time')}"></label></div>`;
  const main = (label, ph) => `<label class="sh-l">${label}<input id="f-lmain" data-focus="1" data-ld="text" maxlength="200" autocomplete="off" placeholder="${ph}" value="${v('text')}"></label>`;
  let body, note = '時刻は、Macが設定の刻み（初めは10分）にまるめて記録します。空にすると、いまの時刻です。';
  if (ty === '歩数') {
    body = `<label class="sh-l">歩数<input id="f-lmain" data-focus="1" data-ld="steps" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="8200" value="${v('steps')}"></label>
      <label class="sh-l">日付<input type="date" data-ld="date" value="${v('date')}"></label>`;
    note = '同じ日の歩数を入れ直すと、あとの入力で書き換わります（前の値は、Macに残ります）。';
  } else if (ty === '就寝') {   // 就寝: 反映先の日付＋時刻＋日付をまたいだ（日付は、ほかの種類とは別に持つ）
    body = `<div class="sh-two"><label class="sh-l">反映先の日付<input type="date" data-ld="bdate" value="${v('bdate')}"></label>
      <label class="sh-l">時刻<input type="time" data-ld="time" value="${v('time')}"></label></div>
      <label class="sh-ck"><input type="checkbox" data-ld="bnd" value="1" ${LOGD.bnd ? 'checked' : ''}>日付をまたいだ（時刻は、反映先の日の翌日）</label>`;
    note = `就寝は、反映先の日付の分として記録します（1日に1つ。同じ日の就寝を入れ直すと、あとの入力で書き換わり、前の時刻はMacに残ります）。初めの設定は、4時より前なら前日の分・「日付をまたいだ」オンです。時刻は、Macが設定の刻み（初めは10分）にまるめて記録します。空にすると、いまの時刻です。`;
  } else if (TIME_TYPES.includes(ty)) {
    body = when;
    note = `${ty}は1日に1つです。同じ日の${ty}を入れ直すと、あとの入力で書き換わります（前の時刻は、Macに残ります）。時刻は、Macが設定の刻み（初めは10分）にまるめて記録します。空にすると、いまの時刻です。`;
  } else if (ty === '食事') {
    body = `<div class="sh-l">区分<div class="sh-kinds eq" style="--kn:4" role="group" aria-label="食事の区分">${MEAL_CATS.map(c => `<button type="button" class="sh-k ${c === LOGD.category ? 'on' : ''}" data-lcat="${c}">${c}</button>`).join('')}</div></div>
      ${main('食べたもの', '例: ラーメン')}${when}`;
  } else if (ty === 'やったこと') {
    body = `${main('やったこと', '例: 部屋の掃除')}
      <label class="sh-l">かかった時間（分・省略できます）<input data-ld="minutes" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="30" value="${v('minutes')}"></label>${when}`;
  } else {
    body = `${main('買ったもの', '例: 牛乳')}
      <label class="sh-l">買った場所（省略できます）<input data-ld="place" maxlength="60" autocomplete="off" placeholder="例: スーパー" value="${v('place')}"></label>${when}`;
  }
  return `<h2>ログを追加</h2>${kinds}${body}<div class="note">${note}</div><div class="hint" id="f-hint"></div>
    <div class="sh-act"><button class="btn" data-sheet-close="1">閉じる</button><button class="btn pri" data-log-go="1">送信待ちに追加</button></div>`;
}
function logSubmit() {
  logSnap();
  const hint = $('f-hint'), bad = m => { hint.textContent = m; }, L = LOGD, nf = x => String(x == null ? '' : x).normalize('NFKC').replace(/[,\s]/g, '');
  const rec = { id: newId(), created_at: isoLocal(new Date()), kind: 'ログ', type: L.type, date: L.type === '就寝' ? L.bdate : L.date };
  if (L.type === '就寝' && L.bnd) rec.next_day = 1;
  if (L.type === '歩数') { const n = nf(L.steps).replace(/歩$/, ''); rec.steps = /^\d+$/.test(n) ? +n : n; }
  else {
    if (L.time) rec.time = L.time;
    if (!TIME_TYPES.includes(L.type)) rec.text = oneLine(L.text);
    if (L.type === '食事') rec.category = L.category;
    if (L.type === 'やったこと') { const m = nf(L.minutes); if (m) rec.minutes = /^\d+$/.test(m) ? +m : m; }
    if (L.type === '買い物') { const pl = oneLine(L.place); if (pl) rec.place = pl; }
  }
  const err = logErr(rec); if (err) return bad(err);
  try { localStorage.setItem('logKind', L.type); } catch (e) { /* 覚えられなくても動く */ }
  OUT.pending.push(rec);
  saveOut().then(ok => { if (!ok) toast('端末に保存できませんでした。送るまで、アプリを閉じないでください'); });
  closeSheet(); render();
  toast(`追加しました（送信待ち ${OUT.pending.length}件）`);
}
function sendHtml() {
  const p = OUT.pending, l = OUT.last;
  const rows = p.map(r => `<div class="sh-item"><span class="sh-chip">${esc(chipOf(r))}</span><span class="sh-tx">${esc(describe(r))}</span>` +
    `<button class="ibtn sm" data-out-del="${esc(r.id)}" aria-label="この入力を削除">${XICON}</button></div>`).join('');
  const last = l ? `<h2>前回の送信（${l.items.length}件・${esc(stamp(l.at))}）</h2>
      <div class="note">Macに届いていないときだけ、もう一度送ってください（Macは同じ入力を二重に登録しません）。</div>
      <div class="sh-act"><button class="btn warn" data-last-clear="1">前回分を消す</button><button class="btn" data-send-again="1">もう一度送る</button></div>` : '';
  return `<h2>送信待ち（${p.length}件）</h2>
    ${rows || '<div class="note">送信待ちはありません。</div>'}
    ${p.length ? '<div class="note">間違いは、右の×で消せます。送ると、この一覧から消えます。</div>' : ''}
    <div class="sh-act"><button class="btn" data-sheet-close="1">閉じる</button><button class="btn pri" data-send-go="1" ${p.length ? '' : 'disabled'}>Macへ送る（${p.length}件）</button></div>${last}`;
}
function renderSheet() {
  const sh = $('sheet');
  if (!ui.sheet) { sh.hidden = true; $('shc').innerHTML = ''; return; }
  $('shc').innerHTML = ui.sheet === 'add' ? addHtml() : ui.sheet === 'log' ? logHtml() : sendHtml();
  sh.hidden = false;
  const f = document.querySelector('#shc [data-focus]'); if (f && (ui.sheet === 'add' || ui.sheet === 'log')) f.focus();   // クリックの中で呼ぶので、iPhoneでもキーボードが出る
}
function openSheet(kind) { ui.sheet = kind; ui.cal = false; renderDrawer(); renderSheet(); }
function closeSheet() { ui.sheet = null; renderSheet(); }
function addSubmit() {
  const hint = $('f-hint'), bad = m => { hint.textContent = m; };
  let rec;
  if (ui.page === 'ledger') {
    const item = $('f-item').value.replace(/\s+/g, ' ').trim(), raw = $('f-amt').value.normalize('NFKC').replace(/[,\s円]/g, '');
    if (!item) return bad('品目を入力してください');
    if (!/^\d+$/.test(raw) || +raw < 1) return bad('金額は、1以上の数字で入力してください');
    const date = $('f-date').value;
    if (!validDate(date)) return bad('日付を選んでください');
    if (date > TODAY()) return bad('先の日付は選べません（今日か、それより前の日にしてください）');
    rec = { id: newId(), created_at: isoLocal(new Date()), kind: '収支', item, amount: +raw, from: $('f-from').value, to: $('f-to').value, date };
  } else {
    const text = $('f-text').value.trim();
    if (!text) return bad('メモを入力してください');
    rec = { id: newId(), created_at: isoLocal(new Date()), kind: ui.kind, text };
  }
  OUT.pending.push(rec);
  saveOut().then(ok => { if (!ok) toast('端末に保存できませんでした。送るまで、アプリを閉じないでください'); });
  closeSheet(); render();
  const other = rec.kind === '収支' && rec.date !== TODAY() ? `${fmtMDW(rec.date)}の分。` : '';   // 今日でない日の収支は、日付も見せる
  toast(`追加しました（${other}送信待ち ${OUT.pending.length}件）`);
}

/* ---------- 縦タイムライン（1日。重なる予定は横に並ぶ。〆は線） ---------- */
/* 予定の見た目（Mac版と同じ。2026-11-15 C5-5）。過ぎた予定は時刻で薄く、くり返し（series_id）は微薄色、重要は黄緑（色は ../style.css の .ser・.imp）。
   iPhone版には設定ページがないので、短い予定の最低の高さと、終了なしの長さ（0=細い線と札）は、ここの定数 */
const VT_MIN_H = 24, EV_LEN = 0, LABH = 19;
function isPast(i) {
  if (i.kind !== '予定') return false;
  if (!timeOf(i.start_at)) return itemDay(i) < TODAY();
  const last = i.end_at && timeOf(i.end_at) ? i.end_at : i.start_at, n = nowMin();
  return last.slice(0, 16) < `${TODAY()}T${pad(Math.floor(n / 60))}:${pad(n % 60)}`;
}
const evCls = i => [isPast(i) ? 'done' : '', i.series_id ? 'ser' : '', i.important ? 'imp' : ''].filter(Boolean).join(' ');
function stackY(ys) {   // 同じ位置の札は、線はそのままで、札だけを上へ積む
  const idx = ys.map((_, k) => k).sort((a, b) => ys[b] - ys[a]); let lim = Infinity; const out = ys.slice();
  idx.forEach(k => { out[k] = Math.min(ys[k], lim); lim = out[k] - LABH; });
  return out;
}
function vTimeline(day) {
  const H = VT_HOUR, minMin = VT_MIN_H / H * 60;
  const all = S.items.filter(i => i.kind === '予定' && live(i) && itemDay(i) === day && timeOf(i.start_at))
    .map(i => { const s = mins(timeOf(i.start_at)); const sameDay = (i.end_at || '').slice(0, 10) === day;
                let e, thin = false;
                if (sameDay && timeOf(i.end_at)) e = mins(timeOf(i.end_at)); else if (i.end_at && !sameDay) e = 1440;
                else if (EV_LEN > 0) e = s + EV_LEN; else { e = s; thin = true; }
                return { i, s, e: Math.min(Math.max(e, s + minMin), 1440), thin }; });
  const evs = all.filter(x => !x.thin).sort((a, b) => a.s - b.s || a.e - b.e);
  const cols = []; let cluster = []; let clusterEnd = -1; const placed = [];
  const flush = () => { const n = Math.max(...cluster.map(x => x.col)) + 1; cluster.forEach(x => { x.n = n; placed.push(x); }); cluster = []; cols.length = 0; clusterEnd = -1; };
  evs.forEach(ev => {
    if (cluster.length && ev.s >= clusterEnd) flush();
    let c = cols.findIndex(end => end <= ev.s); if (c < 0) { c = cols.length; cols.push(0); }
    cols[c] = ev.e; ev.col = c; cluster.push(ev); clusterEnd = Math.max(clusterEnd, ev.e);
  });
  if (cluster.length) flush();
  const hours = Array.from({ length: 24 }, (_, h) => `<div class="hr" style="top:${h * H}px">${pad(h)}:00</div>`).join('');
  const blocks = placed.map(ev => {
    const hpx = (ev.e - ev.s) / 60 * H, one = hpx < 40, tm = timeOf(ev.i.start_at) + (timeOf(ev.i.end_at) ? '–' + timeOf(ev.i.end_at) : '');
    return `<div class="ev ${evCls(ev.i)}${one ? ' one' : ''}" title="${esc(ev.i.title)}" style="top:${ev.s / 60 * H}px;height:${hpx}px;left:${ev.col / ev.n * 100}%;width:${100 / ev.n}%">` +
      (one ? `${esc(ev.i.title)} <span class="tm">${tm}</span>` : `${esc(ev.i.title)}<br>${tm}${ev.i.place ? ' ' + esc(ev.i.place) : ''}`) + `</div>`;
  }).join('');
  const due = evTaskItems().filter(i => i.due_date === day && i.due_time);   // スイッチがオフなら出さない。完了したタスクは薄く
  const thins = all.filter(x => x.thin);
  const dueYs = stackY(due.map(i => mins(i.due_time) / 60 * H)), thinYs = stackY(thins.map(x => x.s / 60 * H));
  const lines = due.map(i => `<div class="dueline ${i.status === 'done' ? 'done' : ''}" style="top:${mins(i.due_time) / 60 * H}px"></div>`).join('') +
    thins.map(x => `<div class="evline ${evCls(x.i)}" style="top:${x.s / 60 * H}px"></div>`).join('');
  const labs = due.map((i, k) => `<div class="duelab ${i.status === 'done' ? 'done' : ''}" style="top:${dueYs[k]}px">〆 ${esc(i.title)} ${i.due_time}</div>`).join('') +
    thins.map((x, k) => `<div class="evlab ${evCls(x.i)}" style="top:${thinYs[k]}px">${esc(timeOf(x.i.start_at) + ' ' + x.i.title)}</div>`).join('');
  const now = day === TODAY() ? `<div class="now" style="top:${nowMin() / 60 * H}px"></div>` : '';
  return `<div class="vt-wrap"><div class="vt" style="height:${24 * H}px">${hours}${lines}<div class="lane">${blocks}</div>${labs}${now}</div></div>`;
}

/* ---------- 各ページ ---------- */
function viewEvents() {
  const day = ui.selDay, d = parseD(day), t = TODAY();
  const untimed = dayEntries(day).filter(i => !itemTime(i) && (i.kind === '予定' || ui.evTasks))   // タスクの札も、スイッチがオフなら出さない
    .concat(evTaskItems().filter(i => i.status === 'done' && i.due_date === day && !i.due_time));   // 完了したタスクは、薄く
  const un = untimed.length ? `<div class="untimed">${untimed.map(i => `<div class="chip ${i.kind === '予定' ? evCls(i) : i.status === 'done' ? 'done' : ''}" title="${esc(i.title)}">${i.kind === 'タスク' ? '〆 ' : ''}${esc(i.title)}${i.place ? ' ' + esc(i.place) : ''}</div>`).join('')}</div>` : '';
  return `<div class="daybar"><button class="ibtn sm" data-daynav="-1" aria-label="前の日">${tri(TRI_L)}</button>
    <div class="dt">${d.getMonth() + 1}月${d.getDate()}日<span class="${dayTone(day)}">${WDE[d.getDay()]}</span></div>
    <button class="ibtn sm" data-daynav="1" aria-label="次の日">${tri(TRI_R)}</button></div>
    ${day !== t ? `<div style="text-align:center;margin:-4px 0 8px"><button class="btn sm" data-daytoday="1">今日へ</button></div>` : ''}
    ${un}${vTimeline(day)}`;
}
/* タスクの丸印は ○未着手 ◐進行中 ◕仕上げ中（Mac版と同じ。形は ../style.css の .dot.<状態>）。
   期限切れ（終わっていなくて、期限が端末の今日より前）のタスクは、状態にかかわらず、丸印を出さず、右に赤い「×期限切れ」を出す（Mac版と同じ）。
   丸印のあった場所は、題名の位置がそろうよう、見えない丸印（.sp）で空けておく。 */
function viewTasks() {
  const t = TODAY();
  let rows = byKind('タスク');
  if (ui.taskDay) rows = rows.filter(i => i.due_date === ui.taskDay);
  rows.sort((a, b) => ((a.due_date || '9') + (a.due_time || '')).localeCompare((b.due_date || '9') + (b.due_time || '')));
  const bar = ui.taskDay ? `<div class="fbar"><span>${fmtMDW(ui.taskDay)} の期限のみ</span><button class="btn sm" data-dayclear="1">解除</button></div>` : '';
  const row = i => {
    const od = !!i.due_date && i.due_date < t;
    const right = [i.due_date ? fmtMDW(i.due_date) + (i.due_time ? '<br>' + i.due_time : '') : '<span class="muted">期限なし</span>',
      od ? '<span class="ovl">×期限切れ</span>' : (inProgress(i) ? `<span class="muted">${ST_LABEL[i.status]}</span>` : '')].filter(Boolean).join('<br>');
    return `<div class="rc"><div class="rl"><span class="sd ${i.status}"><i class="dot ${od ? 'sp' : i.status}"></i><span class="r1">${i.recurring_id ? '↻ ' : ''}${esc(i.title)}</span></span></div>` +
      `<div class="rr">${right}</div></div>`;
  };
  return `${bar}${rows.map(row).join('') || '<div class="card muted">該当するタスクはありません</div>'}`;
}
function viewTodo() {
  const rows = byKind('ToDo').sort(todoSort);
  const row = i => `<div class="rc"><div class="rl"><span class="sd ${i.status}"><i class="dot ${i.status}"></i><span class="r1">${esc(i.title)}</span></span></div>` +
    `<div class="rr">${esc([i.priority, i.horizon].filter(Boolean).join('・'))}${inProgress(i) ? `<br><span class="muted">${ST_LABEL[i.status]}</span>` : ''}</div></div>`;
  return rows.map(row).join('') || '<div class="card muted">未完了のToDoはありません</div>';
}
/* 定期: 現行の期間のカードだけ（Done・管理・過去の記録はない）。今期の回数は、最終更新の時点のもの */
function viewRecurring() {
  const rules = S.recurring.filter(r => r.active && r.mode === 'window');
  const cards = ['daily', 'weekly', 'monthly'].map(f => {
    const lab = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' }[f];
    const rs = rules.filter(r => r.freq === f), per = rs.length ? rs[0].period_label : '';
    const body = rs.map(r => {
      const ok = r.count >= (r.target_count || 1);
      const last = r.last_done ? ` ・最終 ${fmtMDW(r.last_done)} ${timeOf(r.last_done)}` : '';
      return `<div class="rec-item ${ok ? 'ok' : ''}"><div><span class="rt">${ok ? '✓ ' : ''}${esc(r.title)}</span><span class="rm">今期 ${r.count}${r.target_count > 1 ? '/' + r.target_count : ''}回${last}</span></div></div>`;
    }).join('') || '<div class="muted">なし</div>';
    return `<div class="card"><div class="hd"><h2>${lab}</h2><span class="muted">${esc(per)}</span></div>${body}</div>`;
  }).join('');
  return `<div class="note">回数は、最終更新の時点のものです。「完了」は、Macで押します。</div>${cards}`;
}
function viewLedger() {
  let lm = S.ledger_month;
  if (!lm) { const ym = S.today.slice(0, 7); lm = { ym, income: 0, expense: 0 }; S.ledger.forEach(e => { if (e.date.startsWith(ym)) { if (e.kind === '収入') lm.income += e.amount; else if (e.kind === '支出') lm.expense += e.amount; } }); }
  const diff = lm.income - lm.expense, total = S.accounts.reduce((a, b) => a + b.balance, 0);
  const rows = S.ledger.map(e => `<div class="rc"><div class="rl"><div class="r1">${esc(e.item)}</div><div class="r2">${fmtMDW(e.date)}　${esc(e.from_acct || '—')} → ${esc(e.to_acct || '—')}</div></div>` +
    `<div class="rr ${e.kind === '支出' ? 'neg' : e.kind === '収入' ? 'pos' : ''}">${yen(e.amount)}<br><span class="muted">${esc(e.kind)}</span></div></div>`).join('');
  return `<div class="card"><div class="hd"><span class="ph-big">${lm.ym.slice(0, 4)}年${+lm.ym.slice(5)}月</span><span class="ph-big ${diff >= 0 ? 'pos' : 'neg'}">${signed(diff)}</span></div>
      <div class="sumrow"><div><div>支出</div><div class="big neg">${yen(lm.expense)}</div></div><div><div>収入</div><div class="big pos">${yen(lm.income)}</div></div></div>
      <div class="muted" style="margin-top:8px">最終更新の時点（移動・残高調整は含みません）</div></div>
    <div class="card"><h2>残高</h2>${S.accounts.map(a => `<div class="kv"><span>${esc(a.name)}</span><span>${yen(a.balance)}</span></div>`).join('')}<div class="kv total"><span>合計</span><span>${yen(total)}</span></div></div>
    <h2>直近の記録</h2>${rows || '<div class="card muted">まだ記録はありません</div>'}`;
}
function emptyHtml() {
  return `<div class="card empty"><h2 style="margin-top:0">データがまだありません</h2>
    <p>1. Macで、ターミナルから <code>python3 snapshot.py</code> を実行します。</p>
    <p>2. できたファイルを、AirDropでiPhoneへ送り、「ファイル」に保存します。</p>
    <p>3. 下のボタンで、そのファイルを選びます。</p>
    <button class="btn pri lg" data-load="1">データを読み込む</button></div>`;
}
const VIEWS = { events: viewEvents, tasks: viewTasks, todo: viewTodo, recurring: viewRecurring, ledger: viewLedger };
const calPage = () => ui.page === 'events' || ui.page === 'tasks';

/* ---------- 月カレンダー（左から出る引き出し） ---------- */
/* 午前（0:00〜12:00）・午後（12:00〜24:00）のどちらにかかるか。[午前, 午後]（2026-12-06）
   予定: 時刻なし（終日）は両方。12時をまたぐと両方。終わりが別の日なら、その日の24:00まで。終了なしは、始まりの側だけ。
   タスク（〆）: 期限の時刻が12:00より前なら午前、それ以外（時刻なしを含む）は午後。 */
function halfOf(i, day) {
  if (i.kind !== '予定') { const t = i.due_time || ''; return t && mins(t) < 720 ? [true, false] : [false, true]; }
  if (!timeOf(i.start_at)) return [true, true];
  const s = mins(timeOf(i.start_at)), endDay = (i.end_at || '').slice(0, 10);
  let e = s;
  if (endDay && endDay !== day) e = 1440; else if (timeOf(i.end_at)) e = mins(timeOf(i.end_at));
  return [s < 720, s >= 720 || e > 720];
}
function calBounds() {   // 予定は、スナップショットに入っている期間（過去1か月〜先3か月）の月まで
  const r = S && S.events_range;
  return ui.page === 'events' && r ? [r.from.slice(0, 7), r.to.slice(0, 7)] : null;
}
function drawerHtml() {
  const [y, m] = ui.calMonth.split('-').map(Number), isEv = ui.page === 'events';
  const offset = (new Date(y, m - 1, 1).getDay() + 6) % 7, days = new Date(y, m, 0).getDate(), total = Math.ceil((offset + days) / 7) * 7;
  const marks = {};
  const src = isEv ? S.items.filter(i => i.kind === '予定' && live(i)).concat(evTaskItems()) : S.items.filter(i => i.kind === 'タスク' && live(i));
  src.forEach(i => { const k = itemDay(i); if (k) (marks[k] = marks[k] || []).push(i); });
  const sel = isEv ? ui.selDay : ui.taskDay, t = TODAY();
  let cells = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].map((n, k) => `<div class="h ${k === 5 ? 'sat' : k === 6 ? 'sun' : ''}">${n}</div>`).join('');
  for (let k = 0; k < total; k++) {
    const dn = k - offset + 1;
    if (dn < 1 || dn > days) { cells += '<div class="cell out"></div>'; continue; }
    const key = `${y}-${pad(m)}-${pad(dn)}`, list = marks[key] || [];
    /* 丸は、午前（上の段）と午後（下の段）に分けて出す（2026-12-06）。段ごとに、色ごとに1つ
       （予定は 重要・くり返し・標準 の順で、あるものだけ。そのあとに、タスクがあれば中抜きの丸。タスクが完了だけなら薄く） */
    const row = half => {
      const l = list.filter(i => halfOf(i, key)[half]), has = f => l.some(f), tk = l.filter(i => i.kind === 'タスク');
      return [has(i => i.kind === '予定' && i.important) ? '<i class="imp"></i>' : '',
        has(i => i.kind === '予定' && !i.important && i.series_id) ? '<i class="ser"></i>' : '',
        has(i => i.kind === '予定' && !i.important && !i.series_id) ? '<i></i>' : '',
        tk.length ? `<i class="t${tk.every(i => i.status === 'done') ? ' done' : ''}"></i>` : ''].join('');
    };
    cells += `<div class="cell ${key === sel ? 'sel' : ''}" data-day="${key}"><span class="dn ${dayTone(key)} ${key === t ? 'today' : ''}">${dn}</span>` +
      `<div class="mk am">${row(0)}</div><div class="mk pm">${row(1)}</div></div>`;
  }
  const b = calBounds(), ym = ui.calMonth;
  const prevOff = b && ym <= b[0], nextOff = b && ym >= b[1];
  const sw = isEv ? `<div class="dr-sw"><button type="button" class="tgl ${ui.evTasks ? 'on' : ''}" role="switch" data-evtasks="1" aria-checked="${ui.evTasks}"><span class="knob"></span><span class="tl">〆 タスクも表示</span></button></div>` : '';
  return `<div class="dr-head"><h2 class="calttl">${y}年${m}月</h2><div class="dr-nav">
      <button class="ibtn sm" data-cal="-1" aria-label="前の月" ${prevOff ? 'disabled' : ''}>${tri(TRI_L)}</button><button class="btn sm" data-caltoday="1">今月</button>
      <button class="ibtn sm" data-cal="1" aria-label="次の月" ${nextOff ? 'disabled' : ''}>${tri(TRI_R)}</button>
      <button class="ibtn sm" data-close-cal="1" aria-label="閉じる"><svg class="tri" viewBox="0 0 10 10" width="12" height="12"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg></button></div></div>
    ${sw}<div class="cal">${cells}</div>
    <div class="dr-legend">${isEv ? '日を押すと、その日の予定が開きます' : '日を押すと、その日が期限のタスクだけに絞ります'}<br>丸は、上の段が午前（0〜12時）、下の段が午後（12〜24時）<br>${isEv ? '<i></i>予定<i class="ser"></i>くり返し<i class="imp"></i>重要' : '<i class="t"></i>タスク'}${isEv && ui.evTasks ? '<i class="t"></i>タスク（〆）' : ''}</div>`;
}
function renderDrawer() {
  const open = ui.cal && calPage() && !!S;
  if (open) $('drp').innerHTML = drawerHtml();
  $('drawer').classList.toggle('open', open);
}

/* ---------- 描画 ---------- */
function topHtml() {
  const d = new Date(), key = ymd(d);
  const cal = S && calPage() ? `<button class="ibtn" data-open-cal="1" aria-label="カレンダー">${icon('events')}</button>` : '';
  const sub = S ? `最終更新: ${stamp(S.generated_at)}（${ageText()}）` : 'データ未読み込み';
  const stale = S && (ageMin() || 0) >= 2880, n = OUT.pending.length;
  /* 送信: 紙飛行機のアイコンだけ。送信待ちがあれば、右上に黄緑の件数バッジ（0件は出さない）。前回分だけが残っているときも押せる（もう一度送る） */
  const snd = `<button class="ibtn ${n ? 'on' : ''}" data-send="1" aria-label="${n ? `送信待ち${n}件を送る` : '送信'}" ${n || OUT.last ? '' : 'disabled'}>${icon('send')}${n ? `<span class="bd">${n > 99 ? '99+' : n}</span>` : ''}</button>`;
  return `<div class="th-row"><div class="th-date ${dayTone(key)}">${d.getMonth() + 1}/${d.getDate()}<span>${WDE[d.getDay()]}</span></div>
    <div class="th-btns">${cal}<button class="ibtn" data-load="1" aria-label="データを読み込む">${icon('load')}</button>${snd}</div></div>
    <div class="th-subrow"><div class="th-sub ${stale ? 'stale' : ''}">${sub}${stale ? ' ・古くなっています' : ''}</div></div>`;
}
let lastPage = null;
function render() {
  $('top').innerHTML = topHtml();
  $('tabs').innerHTML = TABS.map(([id, name]) => `<button class="tb ${ui.page === id ? 'on' : ''}" data-tab="${id}" aria-label="${name}">${icon(id)}<span>${name}</span></button>`).join('');
  const v = $('view'), keep = v.scrollTop;
  v.innerHTML = (S ? VIEWS[ui.page]() : emptyHtml()) + `<div class="foot">AmeSSIST iPhone ${APP_VER}　<button class="btn sm" data-update="1">更新を確認</button></div>`;
  v.scrollTop = lastPage === ui.page ? keep : 0; lastPage = ui.page;
  const w = document.querySelector('.vt-wrap');   // 今日なら今の時刻の少し前、ほかの日は7:30から
  if (w) w.scrollTop = VT_HOUR * (ui.selDay === TODAY() ? Math.max(0, nowMin() / 60 - 1.5) : 7.5);
  renderDrawer();
}

/* ---------- 操作 ---------- */
document.addEventListener('click', e => {
  const t = e.target; let el;
  /* 入力（段階2）: データを読み込んでいなくても使える */
  if (t.closest('[data-add]')) { openSheet('add'); return; }
  if (t.closest('[data-log]')) { openLog(); return; }
  if (t.closest('[data-send]')) { openSheet('send'); return; }
  if (t.closest('[data-sheet-bg]')) {   // 背景を押して閉じるのは、入力が空のときだけ（打ちかけの文字を、うっかり消さない）
    const v = ($('f-text') || $('f-item') || $('f-lmain') || {}).value; if (!v || !v.trim()) closeSheet(); return;
  }
  if (t.closest('[data-sheet-close]')) { closeSheet(); return; }
  if ((el = t.closest('[data-kind]'))) {
    ui.kind = el.dataset.kind;
    document.querySelectorAll('#shc .sh-k').forEach(b => b.classList.toggle('on', b === el)); return;
  }
  if ((el = t.closest('[data-lday]'))) { const f = $('f-date'); if (f) { f.value = daysAgo(+el.dataset.lday); ldDaySync(); } return; }
  if (t.closest('[data-add-go]')) { addSubmit(); return; }
  if (t.closest('[data-log-go]')) { logSubmit(); return; }
  if ((el = t.closest('[data-ltype]'))) { logSnap(); LOGD.type = el.dataset.ltype; renderSheet(); return; }
  if ((el = t.closest('[data-lcat]'))) {
    LOGD.category = el.dataset.lcat;
    document.querySelectorAll('#shc [data-lcat]').forEach(b => b.classList.toggle('on', b === el)); return;
  }
  if ((el = t.closest('[data-out-del]'))) {
    OUT.pending = OUT.pending.filter(r => r.id !== el.dataset.outDel); saveOut(); renderSheet(); render(); return;
  }
  if (t.closest('[data-send-go]')) { doSend(false); return; }
  if (t.closest('[data-send-again]')) { doSend(true); return; }
  if (t.closest('[data-last-clear]')) { OUT.last = null; saveOut(); renderSheet(); render(); return; }
  if ((el = t.closest('[data-tab]'))) { ui.page = el.dataset.tab; ui.cal = false; render(); return; }
  if (t.closest('[data-load]')) { $('pick').click(); return; }
  if (t.closest('[data-update]')) { checkUpdate(true); return; }
  if (!S) return;
  if (t.closest('[data-open-cal]')) { ui.cal = true; if (!ui.calMonth) ui.calMonth = TODAY().slice(0, 7); renderDrawer(); return; }
  if (t.closest('[data-close-cal]')) { ui.cal = false; renderDrawer(); return; }
  if ((el = t.closest('[data-cal]'))) {
    const [y, m] = ui.calMonth.split('-').map(Number), d = new Date(y, m - 1 + +el.dataset.cal, 1);
    const ym = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, b = calBounds();
    if (!b || (ym >= b[0] && ym <= b[1])) { ui.calMonth = ym; renderDrawer(); }
    return;
  }
  if (t.closest('[data-caltoday]')) { ui.calMonth = TODAY().slice(0, 7); renderDrawer(); return; }
  if (t.closest('[data-evtasks]')) {
    ui.evTasks = !ui.evTasks;
    try { localStorage.setItem('evTasks', ui.evTasks ? '1' : '0'); } catch (e2) { /* 覚えられなくても動く */ }
    render(); return;   // 縦タイムラインの〆も、このスイッチに従う（カレンダーだけでなく、後ろの画面も描き直す）
  }
  if ((el = t.closest('[data-day]'))) {
    if (ui.page === 'tasks') ui.taskDay = ui.taskDay === el.dataset.day ? null : el.dataset.day;
    else { ui.selDay = el.dataset.day; ui.calMonth = el.dataset.day.slice(0, 7); }
    ui.cal = false; render(); return;
  }
  if ((el = t.closest('[data-daynav]'))) { ui.selDay = addDays(ui.selDay, +el.dataset.daynav); ui.calMonth = ui.selDay.slice(0, 7); render(); return; }
  if (t.closest('[data-daytoday]')) { ui.selDay = TODAY(); ui.calMonth = ui.selDay.slice(0, 7); render(); return; }
  if (t.closest('[data-dayclear]')) { ui.taskDay = null; render(); return; }
});
document.addEventListener('change', e => { if (e.target && e.target.id === 'f-date') ldDaySync(); });   // 収支の日付の欄を変えたら、「今日」「昨日」の色を合わせる
document.addEventListener('input', e => { if (e.target && e.target.id === 'f-date') ldDaySync(); });
$('pick').addEventListener('change', async e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) await loadFile(f); });
/* 左端から右へのスワイプでカレンダーを開き、引き出しの上で左へのスワイプで閉じる（補助。ボタンが本筋） */
let sw0 = null;
document.addEventListener('touchstart', e => { const p = e.touches[0]; sw0 = { x: p.clientX, y: p.clientY }; }, { passive: true });
document.addEventListener('touchend', e => {
  if (!sw0 || !S) return; const p = e.changedTouches[0], dx = p.clientX - sw0.x, dy = p.clientY - sw0.y, x0 = sw0.x; sw0 = null;
  if (Math.abs(dy) > 50 || Math.abs(dx) < 60) return;
  if (!ui.cal && x0 < 28 && dx > 0 && calPage()) { ui.cal = true; if (!ui.calMonth) ui.calMonth = TODAY().slice(0, 7); renderDrawer(); }
  else if (ui.cal && dx < 0) { ui.cal = false; renderDrawer(); }
}, { passive: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (S) render(); autoUpdate(); } });   // 日付が変わっていても、端末の時計で作り直す

/* 画面のコードの更新確認。通信するのは sw.js だけ（約1.5KB）。自動は1日1回まで。新しい版があれば、全ファイルを取り直して保存する。
   反映は、アプリを閉じて開き直したとき。Wi-Fiかどうかは、iPhoneのSafariでは調べられないので、回数を減らして通信量を抑える。 */
const swOk = () => 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost');
async function checkUpdate(manual) {
  if (!swOk()) { if (manual) toast('この環境では更新を確認できません'); return; }
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) { if (manual) toast('まだ端末に保存されていません'); return; }
  try { await reg.update(); } catch (e) { if (manual) toast('確認できませんでした（圏外です）'); return; }
  try { localStorage.setItem('lastUpd', String(Date.now())); } catch (e) { /* 覚えられなくても動く */ }
  if (manual) toast('確認しました。新しい版があれば、保存します');
}
function autoUpdate() {
  let last = 0; try { last = +localStorage.getItem('lastUpd') || 0; } catch (e) { /* 次へ */ }
  if (Date.now() - last > 24 * 3600 * 1000) checkUpdate(false);
}

(async () => {
  S = await loadSnap();
  if (S && validate(S)) S = null;   // 壊れた保存データは使わない
  await loadOut();
  ui.calMonth = TODAY().slice(0, 7); ui.selDay = TODAY();
  render();
  if (swOk()) {
    navigator.serviceWorker.register('sw.js').then(reg => {
      reg.addEventListener('updatefound', () => {
        const w = reg.installing; if (!w) return;
        w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) toast('新しい版を保存しました。アプリを閉じて開き直すと反映されます'); });
      });
      autoUpdate();
    }).catch(() => { /* 登録できなくても、画面は動く */ });
  }
})();
