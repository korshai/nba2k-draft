// NBA 2K Korea League · Fantasy Draft
// 정적 사이트(GitHub Pages) + Firebase Spark(익명 로그인 + Firestore). 서버 코드 없음, 권한은 firestore.rules.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, signInAnonymously, onAuthStateChanged, connectAuthEmulator } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {
  getFirestore, connectFirestoreEmulator, doc, getDoc, getDocs, setDoc, updateDoc, collection,
  onSnapshot, writeBatch, query, orderBy, serverTimestamp, runTransaction, deleteField,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { firebaseConfig } from './firebase-config.js';

/* ───────── 상수 ───────── */
const TEAMS = [
  ['ATL', 'Atlanta Hawks'], ['BOS', 'Boston Celtics'], ['BKN', 'Brooklyn Nets'], ['CHA', 'Charlotte Hornets'],
  ['CHI', 'Chicago Bulls'], ['CLE', 'Cleveland Cavaliers'], ['DAL', 'Dallas Mavericks'], ['DEN', 'Denver Nuggets'],
  ['DET', 'Detroit Pistons'], ['GSW', 'Golden State Warriors'], ['HOU', 'Houston Rockets'], ['IND', 'Indiana Pacers'],
  ['LAC', 'LA Clippers'], ['LAL', 'Los Angeles Lakers'], ['MEM', 'Memphis Grizzlies'], ['MIA', 'Miami Heat'],
  ['MIL', 'Milwaukee Bucks'], ['MIN', 'Minnesota Timberwolves'], ['NOP', 'New Orleans Pelicans'], ['NYK', 'New York Knicks'],
  ['OKC', 'Oklahoma City Thunder'], ['ORL', 'Orlando Magic'], ['PHI', 'Philadelphia 76ers'], ['PHX', 'Phoenix Suns'],
  ['POR', 'Portland Trail Blazers'], ['SAC', 'Sacramento Kings'], ['SAS', 'San Antonio Spurs'], ['TOR', 'Toronto Raptors'],
  ['UTA', 'Utah Jazz'], ['WAS', 'Washington Wizards'], ['FA', 'Free Agency'],
];
const TEAM_NAME = Object.fromEntries(TEAMS);
const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'];

/* ───────── 도우미 ───────── */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
const ALNUM = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const randId = (n) => Array.from(crypto.getRandomValues(new Uint32Array(n)), (x) => ALNUM[x % ALNUM.length]).join('');
const slug = (s) => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'p-' + randId(6);
const fmtTime = (ts) => {
  const d = ts?.toDate ? ts.toDate() : ts ? new Date(ts) : null;
  return d ? d.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
};
const ovrClass = (o) => (o >= 90 ? 'o-elite' : o >= 85 ? 'o-star' : o >= 80 ? 'o-good' : o >= 75 ? 'o-mid' : 'o-low');

function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.className = 'toast'), 3200);
}

function modal(html, buttons = [{ label: '닫기', value: null }]) {
  return new Promise((resolve) => {
    const m = $('#modal');
    m.innerHTML = `<div class="sheet"><div class="sheet-body">${html}</div><div class="sheet-actions">${buttons
      .map((b, i) => `<button data-i="${i}" class="${b.cls || (i === buttons.length - 1 ? 'btn gold' : 'btn ghost')}">${esc(b.label)}</button>`)
      .join('')}</div></div>`;
    m.classList.remove('hidden');
    const close = (v) => { m.classList.add('hidden'); m.innerHTML = ''; resolve(v); };
    m.onclick = (e) => {
      if (e.target === m) return close(null);
      const b = e.target.closest('button[data-i]');
      if (b) close(buttons[+b.dataset.i].value);
    };
  });
}
const confirmBox = (html, okLabel = '확인') => modal(html, [{ label: '취소', value: false }, { label: okLabel, value: true }]);

async function run(label, fn) {
  try { await fn(); } catch (e) {
    console.error(e);
    toast(`${label} 실패: ${e.code === 'permission-denied' ? '권한이 없거나 순서가 바뀌었습니다' : e.message}`, true);
  }
}

/* ───────── 상태 ───────── */
const S = {
  user: null, token: localStorage.getItem('draftToken'), me: null,
  app: {}, people: {}, roster: {}, rosterAt: null, seasons: [], keys: [],
  sid: null, followCurrent: true, season: null, picks: {}, snap: null,
  tab: 'board', q: '', pos: 'ALL', team: 'ALL', onlyAvail: true, editPick: null, showAll: false,
  seasonSubs: [], keysSub: null, revealed: null,
  // 지명 요약 문서(seasons/{sid}/board/main): 있으면 picks 컬렉션 대신 이 문서 1개만 구독한다
  boardOn: false, picksSub: null, seasonDocSub: null, seasonsLoaded: false, rebuilding: null,
  // MY BOARD(seasons/{sid}/wish/{내 memberId}): 본인 문서 1개만 구독.
  // wishBase·wishV = 서버(구독)로 받은 목록·버전, wishOps = 아직 저장 전인 내 수정(담기·빼기·자리 바꾸기). 화면 = wishBase 에 wishOps 를 다시 적용한 것
  wish: [], wishSub: null, wishTimer: null, wishKey: null, wishBase: [], wishV: 0, wishOps: [], wishFirst: 0, wishBusy: false, wishTry: 0,
};

/* ───────── Firebase ───────── */
const configured = !String(firebaseConfig.apiKey).startsWith('YOUR');
let db, auth;

/* 지명 요약 문서 seasons/{sid}/board/main = { p: { "픽번호": picks/{픽번호} 문서와 똑같은 내용 } }
   picks 를 쓰는 모든 batch·트랜잭션이 같은 칸을 함께 쓴다(firestore.rules 가 같은지 검사) */
const boardRef = (sid) => doc(db, 'seasons', sid, 'board', 'main');
const cellUpdate = (no, fields) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [`p.${no}.${k}`, v]));
function picksFromBoard(p) {
  const out = {};
  for (const v of Object.values(p || {})) out[v.no] = v;
  return out;
}

/* ───────── 계산 ───────── */
const slots = () => S.season?.slots || [];
const order = () => S.season?.order || [];
const nameOf = (id) => S.people[id]?.name || '(삭제된 리그원)';
function pickInfo(n) {
  const t = order().length || 1;
  return { round: Math.floor(n / t) + 1, inRound: (n % t) + 1, overall: n + 1 };
}
const rosterView = () => (S.season?.status === 'ended' && S.snap ? S.snap : S.roster);
function playerOf(pk) {
  const r = rosterView()[pk.playerId];
  return r ? { ...r, id: pk.playerId } : { id: pk.playerId, n: pk.name, pos: pk.pos, o: pk.ovr, t: pk.team, gone: true };
}
function takenMap() {
  const m = {};
  for (const pk of Object.values(S.picks)) m[pk.playerId] = pk;
  return m;
}
function onClock() {
  const s = S.season;
  if (!s || s.status !== 'drafting' || s.nextPick >= slots().length) return null;
  return s.nextPick;
}
const isAdmin = () => !!S.me?.admin;
const myTurn = () => { const n = onClock(); return n != null && !!S.me && slots()[n] === S.me.memberId; };
const canEditPick = (pk) => S.season?.status === 'drafting' && !!S.me && pk.memberId === S.me.memberId && S.season.nextPick === pk.no + 1;
function buildSlots(ord, rounds) {
  const out = [];
  for (let r = 0; r < rounds; r++) out.push(...(r % 2 ? [...ord].reverse() : ord));
  return out;
}
/* MY BOARD: 추첨이 끝나 slots 가 생긴 뒤, 종료 전, 그 시즌 참가자 본인에게만 보인다(개인 링크가 없으면 안 보임) */
const WISH_MAX = 300;
const wishOpen = () => !!S.me && slots().length > 0 && S.season?.status !== 'ended' && order().includes(S.me.memberId);
function teamPicks(id) {
  return Object.values(S.picks).filter((p) => p.memberId === id).sort((a, b) => a.no - b.no);
}

/* NBA 소속팀: 1라운드 지명 때 함께 고른다(팀당 1명) */
const NBA30 = TEAMS.filter(([a]) => a !== 'FA');
const isR1 = (n) => n < order().length;
function nbaTakenMap() {
  const m = {};
  for (const p of Object.values(S.picks)) if (p.nbaTeam) m[p.nbaTeam] = p;
  return m;
}
const nbaOf = (memberId) => Object.values(S.picks).find((p) => p.memberId === memberId && p.nbaTeam)?.nbaTeam || null;
const nbaTag = (memberId) => { const t = nbaOf(memberId); return t ? ` <b class="nba">${esc(t)}</b>` : ''; };
function nbaSelect(cur) {
  const tk = nbaTakenMap();
  return `<label class="block nbapick">NBA 소속팀(1라운드에서 함께 선택)<select id="nbaSel"><option value="">팀 선택</option>${NBA30.map(([a, n]) => {
    const by = tk[a] && a !== cur ? tk[a] : null;
    return `<option value="${a}" ${a === cur ? 'selected' : ''} ${by ? 'disabled' : ''}>${esc(n)}${by ? ` · ${esc(nameOf(by.memberId))}` : ''}</option>`;
  }).join('')}</select></label>`;
}

/* ───────── 추첨 (공 개수 가중, 뽑힌 사람 공 제외) ───────── */
function drawLottery(teams, balls) {
  let rem = [...teams];
  const res = [];
  while (rem.length) {
    const tot = rem.reduce((a, id) => a + Math.max(0, +balls[id] || 0), 0);
    let id;
    if (tot <= 0) id = rem[Math.floor(rand() * rem.length)];
    else {
      let x = rand() * tot;
      for (const c of rem) { x -= Math.max(0, +balls[c] || 0); if (x < 0) { id = c; break; } }
      if (!id) id = [...rem].reverse().find((c) => (+balls[c] || 0) > 0);
    }
    const b = Math.max(0, +balls[id] || 0);
    res.push({ id, balls: b, pct: tot > 0 ? Math.round((b / tot) * 1000) / 10 : Math.round(1000 / rem.length) / 10 });
    rem = rem.filter((c) => c !== id);
  }
  return res;
}

/* ───────── 렌더 ───────── */
function render() {
  renderTop();
  renderHero();
  if (S.tab === 'wish' && !wishOpen()) S.tab = 'board';
  renderTabs();
  renderView();
}

function renderTop() {
  const sel = $('#seasonSel');
  const opts = S.seasons.map((s) => `<option value="${esc(s.id)}" ${s.id === S.sid ? 'selected' : ''}>${esc(s.name)}${s.id === S.app.currentSeason ? ' · 진행' : s.status === 'ended' ? ' · 종료' : ''}</option>`);
  sel.innerHTML = opts.join('') || '<option>시즌 없음</option>';
  sel.disabled = !S.seasons.length;
  $('#whoami').innerHTML = S.me
    ? `<span class="dot"></span>${esc(nameOf(S.me.memberId))}${S.me.admin ? ' <b class="tag-admin">ADMIN</b>' : ''}`
    : '<span class="muted">관전 모드</span>';
}

function renderHero() {
  const h = $('#hero');
  const s = S.season;
  if (!s) {
    h.innerHTML = `<div class="stage"><div class="eyebrow">THE DRAFT</div><div class="otc">COMING SOON</div><div class="sub">아직 시즌이 없습니다${isAdmin() ? ' · 관리 탭에서 시즌을 만드세요' : ''}</div></div>`;
    return;
  }
  const total = slots().length;
  const made = Object.keys(S.picks).length;
  const pct = total ? Math.round((made / total) * 100) : 0;
  let main = '';
  if (s.status === 'setup') {
    main = `<div class="eyebrow">${esc(s.name)}</div><div class="otc">DRAFT LOTTERY</div><div class="sub">순번 추첨을 기다리는 중 · 참가 ${s.teams?.length || 0}팀 · ${s.rounds}라운드</div>`;
  } else if (s.status === 'ready') {
    main = `<div class="eyebrow">${esc(s.name)}</div><div class="otc">THE ORDER IS SET</div><div class="sub">추첨 완료 · 드래프트 시작을 기다리는 중</div>
      <button class="btn gold" data-go="lottery">추첨 결과 보기</button>`;
  } else if (s.status === 'drafting' && onClock() != null) {
    const n = onClock();
    const pi = pickInfo(n);
    const up = slots().slice(n + 1, n + 4).map((id, i) => `<span>${n + 2 + i}. ${esc(nameOf(id))}</span>`).join('');
    main = `<div class="eyebrow">ROUND ${pi.round} · PICK ${pi.inRound} · OVERALL ${pi.overall}</div>
      <div class="otc">ON THE CLOCK</div>
      <div class="clock-name">${esc(nameOf(slots()[n]))}${nbaTag(slots()[n])}</div>
      ${up ? `<div class="upnext"><b>UP NEXT</b>${up}</div>` : ''}
      ${myTurn() ? '<button class="btn gold big" data-go="players">지명하러 가기</button>' : isAdmin() ? '<button class="btn ghost" data-go="players">대리 지명</button>' : ''}`;
  } else if (s.status === 'drafting') {
    main = `<div class="eyebrow">${esc(s.name)}</div><div class="otc">ALL PICKS ARE IN</div><div class="sub">모든 지명 완료 · 관리자 종료 대기</div>`;
  } else {
    main = `<div class="eyebrow">${esc(s.name)} · ${fmtTime(s.endedAt)}</div><div class="otc">FINAL</div><div class="sub">드래프트 종료 · 오버롤은 종료 시점 기준으로 고정</div>`;
  }
  // 직전 픽
  let last = '';
  const lastNo = (s.nextPick ?? 0) - 1;
  const lp = S.picks[lastNo];
  if (lp && s.status === 'drafting') {
    const pl = playerOf(lp);
    last = `<div class="lastpick"><span class="lp-label">THE PICK IS IN · #${lp.no + 1}</span>
      <span class="lp-team">${esc(nameOf(lp.memberId))}${nbaTag(lp.memberId)}</span><span class="lp-sel">selects</span>
      <span class="lp-player">${esc(pl.n)}</span><span class="pos">${esc(pl.pos)}</span><span class="ovr ${ovrClass(pl.o)}">${pl.o ?? '-'}</span>
      ${canEditPick(lp) ? `<button class="btn small ghost" data-edit="${lp.no}">픽 변경</button>` : ''}
      ${canEditPick(lp) && isR1(lp.no) ? `<button class="btn small ghost" data-changeteam="${lp.no}">팀 변경</button>` : ''}</div>`;
  }
  h.innerHTML = `<div class="stage">${main}</div>${last}
    ${total ? `<div class="progress"><div style="width:${pct}%"></div><span>${made} / ${total} PICKS</span></div>` : ''}`;
}

function renderTabs() {
  const tabs = [['board', 'DRAFT BOARD'], ['players', 'PLAYERS'], ['teams', 'TEAMS'], ['lottery', 'LOTTERY']];
  if (wishOpen()) tabs.splice(2, 0, ['wish', 'MY BOARD']);
  if (isAdmin()) tabs.push(['admin', 'ADMIN']);
  $('#tabs').innerHTML = tabs.map(([k, l]) => `<button data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${l}</button>`).join('');
}

function renderView() {
  const v = $('#view');
  if (S.tab === 'admin' && !isAdmin()) S.tab = 'board';
  if (S.tab === 'wish' && !wishOpen()) S.tab = 'board';
  if (S.tab === 'board') v.innerHTML = viewBoard();
  else if (S.tab === 'wish') v.innerHTML = viewWish();
  else if (S.tab === 'players') { if (!$('#plist')) v.innerHTML = viewPlayersShell(); renderPlayerList(); }
  else if (S.tab === 'teams') v.innerHTML = viewTeams();
  else if (S.tab === 'lottery') v.innerHTML = viewLottery();
  else if (S.tab === 'admin') renderAdmin();
}

/* 드래프트 보드 */
function viewBoard() {
  const s = S.season;
  if (!s || !slots().length) return `<div class="empty">추첨이 끝나면 드래프트 보드가 열립니다.</div>`;
  const t = order().length;
  const clock = onClock();
  let html = '';
  for (let r = 0; r < s.rounds; r++) {
    html += `<section class="round"><h3><span>ROUND ${r + 1}</span>${r % 2 ? '<em>↺ SNAKE</em>' : ''}</h3><div class="picks">`;
    for (let i = 0; i < t; i++) {
      const n = r * t + i;
      const pk = S.picks[n];
      const cls = ['pick'];
      if (n === clock) cls.push('clock');
      if (pk) cls.push('done');
      if (S.me && slots()[n] === S.me.memberId) cls.push('mine');
      const pl = pk ? playerOf(pk) : null;
      const editable = pk && (isAdmin() || canEditPick(pk));
      html += `<div class="${cls.join(' ')}" ${editable ? `data-edit="${n}" role="button"` : ''}>
        <div class="pk-no">${n + 1}</div>
        <div class="pk-body">
          <div class="pk-team">${esc(nameOf(slots()[n]))}${nbaTag(slots()[n])}</div>
          ${pl ? `<div class="pk-player">${esc(pl.n)}${pl.tw ? ' <i class="tw">2W</i>' : ''}</div><div class="pk-meta"><span class="pos">${esc(pl.pos)}</span> ${esc(pl.t || '')}</div>`
            : n === clock ? '<div class="pk-otc">ON THE CLOCK</div>' : '<div class="pk-empty">—</div>'}
        </div>
        ${pl ? `<div class="ovr ${ovrClass(pl.o)}">${pl.o ?? '-'}</div>` : ''}
      </div>`;
    }
    html += '</div></section>';
  }
  return html;
}

/* 선수 명단 */
function viewPlayersShell() {
  return `<div class="filters">
      <input id="q" type="search" placeholder="선수 이름 검색" value="${esc(S.q)}" autocomplete="off">
      <div class="chips">${['ALL', ...POSITIONS].map((p) => `<button data-pos="${p}" class="${S.pos === p ? 'on' : ''}">${p}</button>`).join('')}</div>
      <select id="teamF"><option value="ALL">전체 팀</option>${TEAMS.map(([a, n]) => `<option value="${a}" ${S.team === a ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <label class="check"><input id="avail" type="checkbox" ${S.onlyAvail ? 'checked' : ''}> 남은 선수만</label>
    </div>
    <div id="editBanner"></div>
    <div id="plist" class="plist"></div>`;
}

function renderPlayerList() {
  const box = $('#plist');
  if (!box) return;
  const eb = $('#editBanner');
  if (S.editPick != null && S.picks[S.editPick]) {
    const pk = S.picks[S.editPick];
    eb.innerHTML = `<div class="banner">#${pk.no + 1} ${esc(nameOf(pk.memberId))}의 픽(${esc(playerOf(pk).n)})을 바꿀 선수를 고르세요
      ${isR1(pk.no) ? `<button class="btn small gold" data-changeteam="${pk.no}">NBA 팀만 변경${pk.nbaTeam ? ` (지금 ${esc(pk.nbaTeam)})` : ''}</button>` : ''}
      <button class="btn small ghost" data-cancel-edit>취소</button></div>`;
  } else {
    S.editPick = null;
    eb.innerHTML = myTurn() ? `<div class="banner gold">지금 ${esc(nameOf(S.me.memberId))} 차례입니다 · 선수를 지명하세요${isR1(onClock()) ? ' · 1라운드는 NBA 소속팀도 함께 고릅니다' : ''}</div>`
      : isAdmin() && onClock() != null ? `<div class="banner">관리자 대리 지명 가능 · 현재 #${onClock() + 1} ${esc(nameOf(slots()[onClock()]))}</div>` : '';
  }
  const roster = rosterView();
  const taken = takenMap();
  const q = S.q.trim().toLowerCase();
  let list = Object.entries(roster).map(([id, p]) => ({ id, ...p }));
  if (q) list = list.filter((p) => p.n.toLowerCase().includes(q));
  if (S.pos !== 'ALL') list = list.filter((p) => String(p.pos).split('/').includes(S.pos));
  if (S.team !== 'ALL') list = list.filter((p) => p.t === S.team);
  if (S.onlyAvail) list = list.filter((p) => !taken[p.id]);
  list.sort((a, b) => (b.o ?? 0) - (a.o ?? 0) || a.n.localeCompare(b.n));
  if (!Object.keys(roster).length) { box.innerHTML = `<div class="empty">선수 명단이 아직 없습니다${isAdmin() ? ' · 관리 탭에서 명단을 넣으세요' : ''}.</div>`; return; }
  const total = list.length;
  if (!S.showAll) list = list.slice(0, 150);
  const canPickNow = onClock() != null && (myTurn() || isAdmin());
  const editing = S.editPick != null;
  const wishOn = wishOpen();
  box.innerHTML = `<div class="count">${total}명${S.rosterAt && S.season?.status !== 'ended' ? ` · 오버롤 갱신 ${fmtTime(S.rosterAt)}` : S.season?.status === 'ended' ? ' · 종료 시점 오버롤' : ''}</div>` +
    list.map((p, i) => {
      const tk = taken[p.id];
      let act = '';
      if (!tk && editing) act = `<button class="btn small gold" data-change="${esc(p.id)}">이 선수로 변경</button>`;
      else if (!tk && canPickNow && S.season?.status === 'drafting') act = `<button class="btn small gold" data-pick="${esc(p.id)}">${myTurn() ? '지명' : '대리 지명'}</button>`;
      else if (tk) act = `<span class="by">#${tk.no + 1} ${esc(nameOf(tk.memberId))}</span>`;
      return `<div class="prow ${tk ? 'taken' : ''}">
        <div class="rank">${i + 1}</div>
        <div class="ovr ${ovrClass(p.o)}">${p.o ?? '-'}</div>
        <div class="pinfo"><div class="pname">${esc(p.n)}${p.tw ? ' <i class="tw">2W</i>' : ''}</div><div class="pmeta"><span class="pos">${esc(p.pos)}</span> ${esc(TEAM_NAME[p.t] || p.t || '')}</div></div>
        ${!tk && wishOn ? wishBtn(p.id) : ''}<div class="pact">${act}</div></div>`;
    }).join('') +
    (total > list.length ? `<button class="btn ghost wide" data-showall>${total - list.length}명 더 보기</button>` : '');
}

/* MY BOARD: 내가 지명하고 싶은 선수 순서. 이미 지명된 선수는 화면에서만 걸러진다(문서는 그대로) */
const wishBtn = (id) => (S.wish.includes(id)
  ? `<div class="pwish"><button class="btn small wished" data-wish="${esc(id)}" title="MY BOARD에서 빼기">담김</button></div>`
  : `<div class="pwish"><button class="btn small ghost" data-wish="${esc(id)}" title="MY BOARD에 담기">담기</button></div>`);
function viewWish() {
  const roster = rosterView();
  const taken = takenMap();
  const list = S.wish.filter((id) => roster[id] && !taken[id]);
  // 지명 버튼은 PLAYERS 탭과 같은 조건(내 차례 또는 관리자 대리 지명, 드래프트 진행 중)
  const canPickNow = onClock() != null && (myTurn() || isAdmin()) && S.season?.status === 'drafting';
  const hidden = S.wish.length - list.length;
  const head = `<div class="banner">MY BOARD · 나만 보는 지명 후보 목록입니다. PLAYERS 탭에서 <b>담기</b>로 추가하고, 위·아래로 순서를 정하세요.</div>
    ${myTurn() ? `<div class="banner gold">지금 ${esc(nameOf(S.me.memberId))} 차례입니다 · 아래에서 바로 지명할 수 있습니다${isR1(onClock()) ? ' · 1라운드는 NBA 소속팀도 함께 고릅니다' : ''}</div>` : ''}`;
  if (!list.length) return head + `<div class="empty">${S.wish.length ? '담은 선수가 모두 지명됐습니다.' : '아직 담은 선수가 없습니다.'}</div>`;
  return head + `<div class="count">${list.length}명${hidden ? ` · 지명됐거나 명단에 없는 ${hidden}명은 숨김` : ''}</div><div class="plist">` +
    list.map((id, i) => {
      const p = roster[id];
      return `<div class="prow">
        <div class="rank">${i + 1}</div>
        <div class="ovr ${ovrClass(p.o)}">${p.o ?? '-'}</div>
        <div class="pinfo"><div class="pname">${esc(p.n)}${p.tw ? ' <i class="tw">2W</i>' : ''}</div><div class="pmeta"><span class="pos">${esc(p.pos)}</span> ${esc(TEAM_NAME[p.t] || p.t || '')}</div></div>
        <div class="wmove"><button class="btn small ghost" data-wishup="${esc(id)}" ${i === 0 ? 'disabled' : ''} title="위로">▲</button><button class="btn small ghost" data-wishdown="${esc(id)}" ${i === list.length - 1 ? 'disabled' : ''} title="아래로">▼</button><button class="btn small ghost" data-wishdel="${esc(id)}" title="빼기">빼기</button></div>
        <div class="pact">${canPickNow ? `<button class="btn small gold" data-pick="${esc(id)}">${myTurn() ? '지명' : '대리 지명'}</button>` : ''}</div></div>`;
    }).join('') + '</div>';
}

/* MY BOARD 저장: 화면은 바로 바꾸고, 수정은 '동작'(담기·빼기·자리 바꾸기)으로 모아 3초 동안 더 누르지 않으면(길어도 첫 수정 10초 뒤) 한 번에 저장.
   저장할 때는 구독으로 받은 최신 목록에 내 동작을 다시 적용하고 버전(v)을 1 올린다. 규칙이 v = 서버 v + 1 만 받으므로
   다른 기기가 먼저 저장했으면 거부되고, 그 기기 내용을 받은 뒤 내 동작을 다시 얹어 저장한다(서로 덮어쓰지 않음) */
const WISH_DELAY = 3000, WISH_MAXWAIT = 10000;
const wishRef = (sid, memberId) => doc(db, 'seasons', sid, 'wish', memberId);
function wishApply(base, ops) {
  let ids = [...base];
  for (const o of ops) {
    if (o.t === 'add') { if (!ids.includes(o.id)) ids.push(o.id); }
    else if (o.t === 'del') ids = ids.filter((x) => x !== o.id);
    else if (o.t === 'swap') { const a = ids.indexOf(o.a), b = ids.indexOf(o.b); if (a >= 0 && b >= 0) [ids[a], ids[b]] = [ids[b], ids[a]]; }
  }
  return ids;
}
function schedWish(ms) { clearTimeout(S.wishTimer); S.wishTimer = setTimeout(flushWish, ms); }
function wishOp(o) {
  if (!wishOpen() || !S.wishKey) return;
  if (wishApply(S.wish, [o]).length > WISH_MAX) return toast(`MY BOARD에는 ${WISH_MAX}명까지 담을 수 있습니다`, true);
  if (!S.wishOps.length) S.wishFirst = Date.now();
  S.wishOps.push(o);
  S.wish = wishApply(S.wishBase, S.wishOps);
  schedWish(Math.max(0, Math.min(WISH_DELAY, S.wishFirst + WISH_MAXWAIT - Date.now())));
  render();
}
function flushWish() {
  clearTimeout(S.wishTimer); S.wishTimer = null;
  if (!S.wishOps.length || !S.wishKey) return;
  if (S.wishBusy) return schedWish(300); // 앞 저장이 끝난 뒤(버전이 정해진 뒤) 이어서
  const ops = S.wishOps, key = S.wishKey, [sid, memberId] = key;
  S.wishOps = [];
  const ids = wishApply(S.wishBase, ops), v = S.wishV + 1;
  S.wishBusy = true;
  setDoc(wishRef(sid, memberId), { ids, v, at: serverTimestamp() }).then(() => { S.wishTry = 0; }).catch((e) => {
    if (S.wishKey !== key) { if (e.code !== 'permission-denied') console.error(e); return; }
    S.wishOps = [...ops, ...S.wishOps];
    if (e.code === 'permission-denied' && ++S.wishTry <= 3) { schedWish(1000 * S.wishTry); return; } // 다른 기기가 먼저 저장 → 최신 목록을 받은 뒤 다시
    console.error(e);
    S.wishTry = 0; S.wishOps = [];
    S.wish = wishApply(S.wishBase, S.wishOps); render();
    toast(`MY BOARD 저장 실패: ${e.code === 'permission-denied' ? '권한이 없거나 저장할 수 없는 상태입니다' : e.message}`, true);
  }).finally(() => { S.wishBusy = false; });
}
function moveWish(id, d) {
  // 화면에 보이는 순서(지명된 선수 제외) 기준으로 이웃과 자리를 바꾼다
  const roster = rosterView(), taken = takenMap();
  const vis = S.wish.filter((x) => roster[x] && !taken[x]);
  const j = vis.indexOf(id) + d;
  if (j < 0 || j >= vis.length || vis.indexOf(id) < 0) return;
  wishOp({ t: 'swap', a: id, b: vis[j] });
}

/* 팀 */
function viewTeams() {
  const s = S.season;
  if (!s) return '<div class="empty">시즌이 없습니다.</div>';
  const ids = order().length ? order() : s.teams || [];
  if (!ids.length) return '<div class="empty">참가 팀이 없습니다.</div>';
  return `<div class="teams">${ids.map((id, i) => {
    const pks = teamPicks(id);
    const pls = pks.map((pk) => ({ pk, pl: playerOf(pk) }));
    const ovrs = pls.map((x) => x.pl.o).filter((o) => typeof o === 'number');
    const avg = ovrs.length ? (ovrs.reduce((a, b) => a + b, 0) / ovrs.length).toFixed(1) : '—';
    const nt = nbaOf(id);
    return `<div class="team ${S.me?.memberId === id ? 'mine' : ''}">
      <div class="team-head">${order().length ? `<span class="slot">${i + 1}</span>` : ''}<span class="tname">${esc(nameOf(id))}${nt ? `<span class="tnba">${esc(TEAM_NAME[nt] || nt)}</span>` : ''}</span><span class="tavg">AVG <b>${avg}</b></span></div>
      <div class="team-list">${pls.length ? pls.map(({ pk, pl }) => `<div class="trow"><span class="tno">R${pickInfo(pk.no).round} #${pk.no + 1}</span><span class="tpl">${esc(pl.n)}${pl.tw ? ' <i class="tw">2W</i>' : ''}</span><span class="pos">${esc(pl.pos)}</span><span class="ovr ${ovrClass(pl.o)}">${pl.o ?? '-'}</span></div>`).join('') : '<div class="muted small">아직 지명한 선수가 없습니다</div>'}</div>
    </div>`;
  }).join('')}</div>`;
}

/* 추첨 */
function viewLottery() {
  const s = S.season;
  if (!s) return '<div class="empty">시즌이 없습니다.</div>';
  const teams = s.teams || [];
  const tot = teams.reduce((a, id) => a + (+s.balls?.[id] || 0), 0);
  let html = `<section class="card"><h3 class="card-title">LOTTERY BALLS</h3>
    <div class="balls">${teams.map((id) => {
      const b = +s.balls?.[id] || 0;
      return `<div class="ballrow"><span class="bname">${esc(nameOf(id))}</span><span class="bcount">${'●'.repeat(Math.min(b, 20))}${b > 20 ? '+' : ''}</span><span class="bnum">${b}개</span><span class="bpct">1순위 ${tot ? ((b / tot) * 100).toFixed(1) : '0'}%</span></div>`;
    }).join('') || '<div class="muted">참가 팀이 없습니다</div>'}</div></section>`;
  if (s.lottery?.length) {
    const L = s.lottery;
    const shown = S.revealed == null ? L.length : S.revealed;
    html += `<section class="card"><h3 class="card-title">DRAFT ORDER <span class="muted small">${fmtTime(s.lotteryAt)} 추첨</span></h3>
      <div class="order">${L.map((x, i) => {
        const hidden = i < L.length - shown;
        return `<div class="orow ${hidden ? 'hid' : 'rev'}" style="--d:${i}"><span class="onum">${i + 1}</span><span class="oname">${hidden ? '???' : esc(nameOf(x.id))}</span><span class="omuted">${hidden ? '' : `공 ${x.balls}개 · 당첨 확률 ${x.pct}%`}</span></div>`;
      }).join('')}</div>
      <button class="btn ghost" data-reveal>순번 발표 연출 보기</button></section>`;
  } else {
    html += `<div class="empty">아직 추첨 전입니다.</div>`;
  }
  if (isAdmin() && (s.nextPick || 0) === 0 && s.status !== 'ended') {
    html += `<div class="admin-row"><button class="btn gold" data-lottery>${s.lottery?.length ? '재추첨' : '순번 추첨'}</button>
      ${s.status === 'ready' ? '<button class="btn gold" data-start>드래프트 시작</button>' : ''}</div>`;
  }
  return html;
}

async function revealShow() {
  const L = S.season?.lottery;
  if (!L?.length) return;
  for (let k = 0; k <= L.length; k++) {
    S.revealed = k;
    if (S.tab === 'lottery') $('#view').innerHTML = viewLottery();
    await new Promise((r) => setTimeout(r, k === 0 ? 400 : k === L.length - 1 ? 2200 : 1300));
  }
  S.revealed = null;
}

/* ───────── 관리자 ───────── */
function renderAdmin() {
  const v = $('#view');
  if (!$('#adm')) {
    v.innerHTML = `<div id="adm">
      <section class="card"><h3 class="card-title">DRAFT CONTROL</h3><div id="admStatus"></div></section>
      <section class="card"><h3 class="card-title">SEASON</h3><div id="admSeason"></div></section>
      <section class="card"><h3 class="card-title">LEAGUE MEMBERS</h3>
        <div class="inline"><input id="newName" placeholder="리그원 이름(닉네임)"><button class="btn gold" data-addmember>추가</button></div>
        <div id="admMembers"></div></section>
      <section class="card"><h3 class="card-title">2K RATINGS</h3><div id="admRosterInfo"></div>
        <div class="roster-form">
          <select id="impTeam">${TEAMS.map(([a, n]) => `<option value="${a}">${n}</option>`).join('')}</select>
          <textarea id="impText" rows="8" placeholder="2kratings 팀 페이지의 선수 표를 복사해 붙여 넣으세요.&#10;한 줄에 한 명: 이름  포지션  오버롤 (예: Shai Gilgeous-Alexander  PG/SG  97)&#10;투웨이 선수는 줄에 Two-Way 또는 2W 를 넣으면 표시됩니다."></textarea>
          <div class="inline"><button class="btn ghost" data-preview>미리보기</button><button class="btn gold" data-saveteam>이 팀 명단 교체 저장</button></div>
          <div id="impPreview"></div>
          <div class="inline"><label class="btn ghost file">JSON 가져오기<input id="impJson" type="file" accept=".json,application/json" hidden></label>
            <button class="btn ghost" data-exportjson>JSON 내보내기</button></div>
          <div class="muted small">JSON 형식: [{"name":"…","pos":"PG/SG","ovr":97,"team":"OKC","twoWay":false}] — 전체 명단을 교체합니다.</div>
        </div></section>
    </div>`;
    S.admSeasonFor = null;
  }
  renderAdminLive();
}

function renderAdminLive() {
  if (!$('#adm')) return;
  const s = S.season;
  // 상태·버튼
  let st = '';
  if (!s) st = '<div class="muted">시즌이 없습니다. 아래에서 새 시즌을 만드세요.</div>';
  else {
    const label = { setup: '추첨 전', ready: '추첨 완료', drafting: onClock() != null ? `진행 중 · #${onClock() + 1}` : '모든 지명 완료', ended: '종료' }[s.status];
    st = `<div class="kv"><span>시즌</span><b>${esc(s.name)}</b><span>상태</span><b>${label}</b><span>지명</span><b>${Object.keys(S.picks).length} / ${slots().length || s.teams?.length * s.rounds || 0}</b></div>
      <div class="inline wrap">
        ${s.status !== 'ended' && (s.nextPick || 0) === 0 ? `<button class="btn ghost" data-lottery>${s.lottery?.length ? '재추첨' : '순번 추첨'}</button>` : ''}
        ${s.status === 'ready' ? '<button class="btn gold" data-start>드래프트 시작</button>' : ''}
        ${s.status === 'drafting' ? '<button class="btn ghost" data-pause>일시 정지(추첨 완료 상태로)</button>' : ''}
        ${s.status !== 'ended' && Object.keys(S.picks).length ? '<button class="btn danger" data-reset>드래프트 전체 초기화</button>' : ''}
        ${s.status === 'drafting' || s.status === 'ready' ? '<button class="btn danger" data-end>드래프트 종료 · 오버롤 고정</button>' : ''}
        <button class="btn gold" data-newseason>다음 시즌 만들기</button>
        <button class="btn danger" data-delseason>이 시즌 삭제</button>
      </div>
      <div class="muted small">픽 수정: DRAFT BOARD에서 해당 픽을 누르면 다른 선수로 바꿀 수 있습니다(바뀐 선수는 남은 선수로 돌아감).</div>
      ${s.id !== S.app.currentSeason ? `<div class="inline"><span class="muted small">지금 보고 있는 시즌은 진행 시즌이 아닙니다.</span><button class="btn small ghost" data-makecurrent>이 시즌을 진행 시즌으로</button></div>` : ''}`;
  }
  if (!s) st += '<div class="inline"><button class="btn gold" data-newseason>첫 시즌 만들기</button></div>';
  $('#admStatus').innerHTML = st;

  // 시즌 설정 (입력 중 덮어쓰지 않도록 시즌/단계가 바뀔 때만 다시 그림)
  const sigKey = s ? `${s.id}|${s.status}|${s.nextPick}|${(s.teams || []).join(',')}|${s.rounds}|${Object.keys(S.people).length}` : 'none';
  if (S.admSeasonFor !== sigKey) {
    S.admSeasonFor = sigKey;
    if (!s) $('#admSeason').innerHTML = '<div class="muted">시즌이 없습니다.</div>';
    else {
      const locked = (s.nextPick || 0) > 0 || s.status === 'ended';
      const people = Object.entries(S.people).filter(([, p]) => !p.removed);
      $('#admSeason').innerHTML = `
        <div class="form-grid">
          <label>시즌 이름<input id="sName" value="${esc(s.name)}"></label>
          <label>팀별 선발 인원(라운드 수)<input id="sRounds" type="number" min="1" max="30" value="${s.rounds}" ${locked ? 'disabled' : ''}></label>
        </div>
        <div class="muted small">참가 리그원과 추첨공 개수 ${locked ? '(지명이 시작돼 바꿀 수 없음 · 초기화 후 변경)' : ''}</div>
        <div class="plist-admin">${people.map(([id, p]) => `<label class="prow-admin"><input type="checkbox" data-team="${id}" ${(s.teams || []).includes(id) ? 'checked' : ''} ${locked ? 'disabled' : ''}>
          <span>${esc(p.name)}</span><input type="number" min="0" max="999" data-balls="${id}" value="${+s.balls?.[id] || 0}" ${locked ? 'disabled' : ''}> 개</label>`).join('') || '<div class="muted">리그원을 먼저 추가하세요.</div>'}</div>
        <div class="inline"><button class="btn gold" data-saveseason>시즌 설정 저장</button></div>
        ${s.lottery?.length && !locked ? '<div class="muted small">참가자나 공 개수를 바꾸면 기존 추첨 결과는 지워집니다(라운드 수만 바꾸면 유지).</div>' : ''}`;
    }
  }

  // 리그원
  const base = location.origin + location.pathname;
  const byMember = {};
  for (const k of S.keys) (byMember[k.memberId] ||= []).push(k);
  $('#admMembers').innerHTML = Object.entries(S.people).filter(([, p]) => !p.removed).map(([id, p]) => {
    const ks = byMember[id] || [];
    const k = ks[0];
    return `<div class="mrow"><span class="mname">${esc(p.name)}${k?.admin ? ' <b class="tag-admin">ADMIN</b>' : ''}</span>
      ${k ? `<input class="mlink" readonly value="${esc(base + '?k=' + k.id)}"><button class="btn small gold" data-copy="${esc(base + '?k=' + k.id)}">링크 복사</button>` : '<span class="muted small">링크 없음</span>'}
      <button class="btn small ghost" data-reissue="${id}">재발급</button>
      ${k && k.id !== S.me.token ? `<button class="btn small ghost" data-toggleadmin="${k.id}">${k.admin ? '관리자 해제' : '관리자 지정'}</button>` : ''}
      ${id !== S.me.memberId ? `<button class="btn small danger" data-delmember="${id}">삭제</button>` : ''}</div>`;
  }).join('') || '<div class="muted">리그원이 없습니다.</div>';

  // 명단 정보
  const n = Object.keys(S.roster).length;
  const byTeam = {};
  for (const p of Object.values(S.roster)) byTeam[p.t] = (byTeam[p.t] || 0) + 1;
  const missing = TEAMS.filter(([a]) => !byTeam[a]).map(([a]) => a);
  $('#admRosterInfo').innerHTML = `<div class="kv"><span>선수</span><b>${n}명</b><span>마지막 갱신</span><b>${fmtTime(S.rosterAt)}</b></div>
    ${missing.length ? `<div class="muted small">명단이 없는 팀: ${missing.join(' ')}</div>` : '<div class="muted small">30개 팀 + FA 모두 들어 있음</div>'}
    <div class="muted small">드래프트 중 오버롤을 고치면 모든 화면에 바로 반영됩니다. 종료한 시즌은 종료 시점 오버롤로 고정됩니다.</div>`;
}

/* 명단 붙여넣기 파서 */
function parseRosterText(text, team) {
  const P = '(?:PG|SG|SF|PF|C)';
  const POSRE = `(${P}(?:\\s*[/,]\\s*${P})*)`;
  const reA = new RegExp(`^(?:#?\\d{1,3}[.)]?\\s+)?(.+?)\\s+${POSRE}\\s+(\\d{2})(?!\\d)`);
  const reB = new RegExp(`^(\\d{2})\\s+(.+?)\\s+${POSRE}(?:\\s|$)`);
  const out = [];
  const seen = new Set();
  for (let line of text.split(/\r?\n/)) {
    line = line.replace(/\t+/g, '  ').replace(/\s+/g, ' ').trim();
    if (!line) continue;
    const tw = /two[- ]?way|\b2W\b|\(TW\)/i.test(line);
    const clean = line.replace(/\(?two[- ]?way\)?|\(TW\)|\b2W\b/gi, ' ').replace(/\s+/g, ' ').trim();
    let name, pos, ovr, m;
    if ((m = clean.match(reA))) [, name, pos, ovr] = m;
    else if ((m = clean.match(reB))) [, ovr, name, pos] = m;
    else continue;
    ovr = +ovr;
    if (ovr < 40 || ovr > 99) continue;
    name = name.replace(/^[^A-Za-zÀ-ž]+/, '').trim();
    if (!name || name.length < 3) continue;
    const id = slug(name);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, n: name, pos: pos.replace(/\s+/g, '').replace(/,/g, '/'), o: ovr, t: team, ...(tw ? { tw: true } : {}) });
  }
  return out;
}

async function saveRoster(p) {
  await setDoc(doc(db, 'roster', 'current'), { p, at: serverTimestamp() });
}

/* ───────── 동작 ───────── */
async function doPick(pid) {
  const n = onClock();
  if (n == null) return;
  const r = S.roster[pid];
  if (!r) return toast('명단에 없는 선수입니다', true);
  const pi = pickInfo(n);
  const who = nameOf(slots()[n]);
  const r1 = isR1(n);
  S._nba = '';
  const ok = await confirmBox(`<div class="confirm-pick"><div class="eyebrow">ROUND ${pi.round} · PICK ${pi.inRound} · #${n + 1}</div>
    <div class="cp-team">${esc(who)}</div><div class="cp-sel">selects</div>
    <div class="cp-player">${esc(r.n)}</div><div class="cp-meta"><span class="pos">${esc(r.pos)}</span> ${esc(TEAM_NAME[r.t] || r.t)} · <span class="ovr ${ovrClass(r.o)}">${r.o}</span></div>
    ${r1 ? nbaSelect(null) : ''}
    ${!myTurn() ? '<div class="muted small">관리자 대리 지명입니다.</div>' : ''}</div>`, '지명 확정');
  if (!ok) return;
  const nba = S._nba;
  if (r1 && !nba) return toast('1라운드는 NBA 소속팀도 골라야 합니다', true);
  await run('지명', async () => {
    if (onClock() !== n) throw new Error('순번이 이미 넘어갔습니다');
    if (r1 && nbaTakenMap()[nba]) throw new Error(`${TEAM_NAME[nba]}은(는) 이미 다른 리그원이 골랐습니다`);
    const sid = S.sid;
    const board = S.boardOn;
    const memberId = slots()[n];
    const seasonRef = doc(db, 'seasons', sid);
    const takenRef = doc(db, 'seasons', sid, 'taken', pid);
    const nbaRef = r1 ? doc(db, 'seasons', sid, 'nba', nba) : null;
    const pick = {
      no: n, memberId, playerId: pid, name: r.n, pos: r.pos ?? '', team: r.t ?? '', ovr: r.o ?? 0, at: serverTimestamp(),
      ...(r1 ? { nbaTeam: nba } : {}),
    };
    const write = (w) => {
      w.set(doc(db, 'seasons', sid, 'picks', String(n)), pick);
      w.set(takenRef, { no: n });
      if (r1) w.set(nbaRef, { no: n, memberId });
      w.update(seasonRef, { nextPick: n + 1, updatedAt: serverTimestamp() });
      if (board) w.update(boardRef(sid), { [`p.${n}`]: pick }); // 요약 문서의 같은 칸(규칙이 picks 문서와 같은지 검사)
    };
    if (isAdmin()) {
      // 관리자는 규칙의 순번 검사를 받지 않으므로 트랜잭션으로 순번·선수·팀을 서버 값으로 다시 확인한다(본인 지명과 겹치면 한쪽만 성공)
      await runTransaction(db, async (tx) => {
        const ss = await tx.get(seasonRef);
        const tk = await tx.get(takenRef);
        const nb = nbaRef ? await tx.get(nbaRef) : null;
        const s = ss.exists() ? ss.data() : null;
        if (!s || s.status !== 'drafting' || s.nextPick !== n) throw new Error('순번이 이미 넘어갔습니다');
        if (tk.exists()) throw new Error(`${r.n}은(는) 이미 지명된 선수입니다`);
        if (nb?.exists()) throw new Error(`${TEAM_NAME[nba]}은(는) 이미 다른 리그원이 골랐습니다`);
        write(tx);
      });
    } else {
      const b = writeBatch(db);
      write(b);
      await b.commit();
    }
    toast(`#${n + 1} ${r.n} 지명 완료`);
    S.tab = 'board';
    render();
  });
}

async function doChange(no, pid) {
  const old = S.picks[no];
  const r = rosterView()[pid];
  if (!old || !r) return;
  const oldP = playerOf(old);
  const ok = await confirmBox(`<b>#${no + 1} ${esc(nameOf(old.memberId))}</b><br>${esc(oldP.n)} → <b>${esc(r.n)}</b> (${esc(r.pos)} · ${r.o})<br><span class="muted small">${esc(oldP.n)}은(는) 남은 선수로 돌아갑니다.</span>`, '변경');
  if (!ok) return;
  await run('픽 변경', async () => {
    const sid = S.sid;
    const board = S.boardOn;
    const pickRef = doc(db, 'seasons', sid, 'picks', String(no));
    const takenRef = doc(db, 'seasons', sid, 'taken', pid);
    const upd = { playerId: pid, name: r.n, pos: r.pos ?? '', team: r.t ?? '', ovr: r.o ?? 0, at: serverTimestamp() };
    const write = (w, oldPid) => {
      w.update(pickRef, upd);
      w.delete(doc(db, 'seasons', sid, 'taken', oldPid));
      w.set(takenRef, { no });
      if (board) w.update(boardRef(sid), cellUpdate(no, upd));
    };
    if (isAdmin()) {
      // 관리자 수정은 서버의 현재 픽을 읽고 쓴다(본인 수정·다른 지명과 겹쳐도 taken 이 어긋나지 않게)
      await runTransaction(db, async (tx) => {
        const cur = await tx.get(pickRef);
        const tk = await tx.get(takenRef);
        if (!cur.exists()) throw new Error('픽이 이미 지워졌습니다');
        if (tk.exists()) throw new Error(`${r.n}은(는) 이미 지명된 선수입니다`);
        write(tx, cur.data().playerId);
      });
    } else {
      const b = writeBatch(db);
      write(b, old.playerId);
      await b.commit();
    }
    S.editPick = null;
    toast('픽을 바꿨습니다');
    S.tab = 'board';
    render();
  });
}

async function doChangeTeam(no) {
  const pk = S.picks[no];
  if (!pk || !isR1(no) || !(isAdmin() || canEditPick(pk))) return;
  S._nba = pk.nbaTeam || '';
  const ok = await confirmBox(`<b>#${no + 1} ${esc(nameOf(pk.memberId))}</b>의 NBA 소속팀을 바꿉니다.${nbaSelect(pk.nbaTeam || null)}
    <span class="muted small">이미 다른 리그원이 고른 팀은 고를 수 없습니다.</span>`, '변경');
  if (!ok) return;
  const nba = S._nba;
  if (!nba) return toast('팀을 고르세요', true);
  if (nba === pk.nbaTeam) return;
  await run('팀 변경', async () => {
    if (nbaTakenMap()[nba]) throw new Error(`${TEAM_NAME[nba]}은(는) 이미 다른 리그원이 골랐습니다`);
    const sid = S.sid;
    const board = S.boardOn;
    const pickRef = doc(db, 'seasons', sid, 'picks', String(no));
    const nbaRef = doc(db, 'seasons', sid, 'nba', nba);
    const upd = { nbaTeam: nba, at: serverTimestamp() };
    const write = (w, oldTeam, memberId) => {
      w.update(pickRef, upd);
      if (oldTeam) w.delete(doc(db, 'seasons', sid, 'nba', oldTeam));
      w.set(nbaRef, { no, memberId });
      if (board) w.update(boardRef(sid), cellUpdate(no, upd));
    };
    if (isAdmin()) {
      await runTransaction(db, async (tx) => {
        const cur = await tx.get(pickRef);
        const nb = await tx.get(nbaRef);
        if (!cur.exists()) throw new Error('픽이 이미 지워졌습니다');
        if (nb.exists()) throw new Error(`${TEAM_NAME[nba]}은(는) 이미 다른 리그원이 골랐습니다`);
        write(tx, cur.data().nbaTeam, cur.data().memberId);
      });
    } else {
      const b = writeBatch(db);
      write(b, pk.nbaTeam, pk.memberId);
      await b.commit();
    }
    S.editPick = null;
    toast(`NBA 소속팀을 ${TEAM_NAME[nba]}(으)로 바꿨습니다`);
    S.tab = 'board';
    $('#view').innerHTML = '';
    render();
  });
}

async function runLottery() {
  const s = S.season;
  const teams = s.teams || [];
  if (teams.length < 2) return toast('참가 리그원이 2명 이상이어야 합니다', true);
  const ok = await confirmBox(`${s.lottery?.length ? '<b>재추첨</b>합니다. 기존 순번은 사라집니다.' : '순번 추첨을 진행합니다.'}<br><span class="muted small">공 개수 비율로 1순위부터 뽑고, 뽑힌 사람의 공은 빠집니다. 라운드는 스네이크 순서입니다.</span>`, '추첨');
  if (!ok) return;
  await run('추첨', async () => {
    const L = drawLottery(teams, s.balls || {});
    const ord = L.map((x) => x.id);
    await updateDoc(doc(db, 'seasons', S.sid), {
      lottery: L, order: ord, slots: buildSlots(ord, s.rounds), status: 'ready', nextPick: 0, lotteryAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    S.tab = 'lottery';
    render();
    revealShow();
  });
}

async function deleteAllPicks(sid, board) {
  const [pk, tk, nb] = await Promise.all([getDocs(collection(db, 'seasons', sid, 'picks')), getDocs(collection(db, 'seasons', sid, 'taken')), getDocs(collection(db, 'seasons', sid, 'nba'))]);
  const refs = [...pk.docs, ...tk.docs, ...nb.docs].map((d) => d.ref);
  for (let i = 0; i < refs.length; i += 450) {
    const b = writeBatch(db);
    const chunk = refs.slice(i, i + 450);
    chunk.forEach((r) => b.delete(r));
    // 지운 픽의 칸을 같은 batch에서 요약 문서에서도 지운다(요약 문서와 picks 가 어느 순간에도 같게)
    const cells = chunk.filter((r) => r.parent.id === 'picks').map((r) => [`p.${r.id}`, deleteField()]);
    if (board && cells.length) b.update(boardRef(sid), Object.fromEntries(cells));
    await b.commit();
  }
}

async function newSeason() {
  const prev = S.seasons.find((x) => x.id === S.app.currentSeason) || S.seasons[0];
  if (prev && prev.status !== 'ended') {
    const go = await confirmBox(`진행 중인 시즌(<b>${esc(prev.name)}</b>)이 아직 종료되지 않았습니다.<br>그래도 새 시즌을 만들까요? 기존 시즌 결과는 그대로 남습니다.`, '만들기');
    if (!go) return;
  }
  // modal 이 닫히면 입력칸이 사라지므로 입력값은 input 이벤트로 S._nsName 에 받아 둔다
  S._nsName = '';
  const go = await modal(`<label class="block">새 시즌 이름<input id="nsName" value="시즌 ${S.seasons.length + 1}"></label>
    <div class="muted small">참가자·공 개수·라운드 수는 지난 시즌 설정을 가져옵니다. 새 시즌은 최신 오버롤로 시작합니다.</div>`,
  [{ label: '취소', value: null }, { label: '만들기', value: 'ok' }]);
  if (!go) return;
  const name = S._nsName;
  await run('시즌 생성', async () => {
    const ref = doc(collection(db, 'seasons'));
    const b = writeBatch(db);
    b.set(ref, {
      name: S._nsName || name || `시즌 ${S.seasons.length + 1}`, status: 'setup', rounds: prev?.rounds || 13,
      teams: (prev?.teams || []).filter((id) => S.people[id] && !S.people[id].removed), balls: prev?.balls || {},
      nextPick: 0, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    b.set(boardRef(ref.id), { p: {} });
    b.set(doc(db, 'meta', 'app'), { currentSeason: ref.id }, { merge: true });
    await b.commit();
    S.followCurrent = true;
    toast('새 시즌을 만들었습니다');
  });
}

/* 시즌 삭제(관리자): 추첨·지명·NBA 소속팀·종료 고정본까지 모두 지우고, 진행 시즌이면 남은 최신 시즌으로 넘김 */
async function deleteSeason() {
  const s = S.season;
  if (!s) return;
  const sid = S.sid;
  const sname = String(s.name || '').trim();
  S._delName = '';
  const go = await modal(`<b>시즌 삭제</b><br><b>${esc(sname)}</b>의 추첨 결과·지명·NBA 소속팀·종료 기록이 모두 지워지고 되돌릴 수 없습니다.<br>리그원 명단과 2K 명단은 그대로 남습니다.
    <label class="block">확인을 위해 시즌 이름을 그대로 입력하세요<input id="delName" autocomplete="off" placeholder="${esc(sname)}"></label>`,
  [{ label: '취소', value: null }, { label: '삭제', value: 'ok', cls: 'btn danger' }]);
  if (!go) return;
  if (S._delName !== sname) return toast('시즌 이름이 맞지 않아 삭제하지 않았습니다', true);
  await run('시즌 삭제', async () => {
    await deleteAllPicks(sid, S.boardOn);
    const snaps = await getDocs(collection(db, 'seasons', sid, 'snap'));
    const rest = S.seasons.filter((x) => x.id !== sid);
    const wasCurrent = S.app.currentSeason === sid;
    const b = writeBatch(db);
    snaps.docs.forEach((d) => b.delete(d.ref));
    b.delete(boardRef(sid));
    Object.keys(S.people).forEach((id) => b.delete(wishRef(sid, id))); // MY BOARD(읽지 않고 경로로만 삭제, 없는 문서는 그냥 넘어감)
    if (wasCurrent) b.set(doc(db, 'meta', 'app'), { currentSeason: rest[0]?.id || null }, { merge: true });
    b.delete(doc(db, 'seasons', sid));
    await b.commit();
    S.followCurrent = true;
    setSeason(wasCurrent ? rest[0]?.id || null : S.app.currentSeason || null);
    toast(`${sname} 시즌을 삭제했습니다`);
  });
}

/* ───────── 이벤트 ───────── */
document.addEventListener('input', (e) => {
  if (e.target.id === 'q') { S.q = e.target.value; S.showAll = false; renderPlayerList(); }
  if (e.target.id === 'nsName') S._nsName = e.target.value.trim();
  if (e.target.id === 'delName') S._delName = e.target.value.trim();
});
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'seasonSel') { S.followCurrent = t.value === S.app.currentSeason; setSeason(t.value); }
  if (t.id === 'teamF') { S.team = t.value; renderPlayerList(); }
  if (t.id === 'nbaSel') S._nba = t.value;
  if (t.id === 'avail') { S.onlyAvail = t.checked; renderPlayerList(); }
  if (t.id === 'impJson' && t.files[0]) {
    await run('JSON 가져오기', async () => {
      const arr = JSON.parse(await t.files[0].text());
      if (!Array.isArray(arr)) throw new Error('배열 형식이 아닙니다');
      const p = {};
      for (const x of arr) {
        if (!x.name || typeof x.ovr !== 'number') continue;
        const team = TEAM_NAME[x.team] ? x.team : (TEAMS.find(([, n]) => n === x.team)?.[0] || 'FA');
        p[x.id || slug(x.name)] = { n: x.name, pos: x.pos || '', o: x.ovr, t: team, ...(x.twoWay ? { tw: true } : {}) };
      }
      if (!Object.keys(p).length) throw new Error('읽을 수 있는 선수가 없습니다');
      if (!(await confirmBox(`${Object.keys(p).length}명으로 전체 명단을 교체합니다.`, '교체'))) return;
      await saveRoster(p);
      toast(`명단 ${Object.keys(p).length}명 저장`);
    });
    t.value = '';
  }
});

document.addEventListener('click', async (e) => {
  const el = e.target.closest('button, [data-edit], [data-go]');
  if (!el) return;
  const d = el.dataset;
  if (d.tab) { S.tab = d.tab; S.revealed = null; if (d.tab !== 'players') S.editPick = null; $('#view').innerHTML = ''; render(); window.scrollTo({ top: $('#tabs').offsetTop - 8, behavior: 'smooth' }); return; }
  if (d.go) { S.tab = d.go; $('#view').innerHTML = ''; render(); return; }
  if (d.pos) { S.pos = d.pos; $$('.chips button').forEach((b) => b.classList.toggle('on', b.dataset.pos === d.pos)); renderPlayerList(); return; }
  if ('showall' in d) { S.showAll = true; renderPlayerList(); return; }
  if (d.pick) return doPick(d.pick);
  if (d.wish) { const id = d.wish; wishOp({ t: S.wish.includes(id) ? 'del' : 'add', id }); return; }
  if (d.wishup) return moveWish(d.wishup, -1);
  if (d.wishdown) return moveWish(d.wishdown, 1);
  if (d.wishdel) { wishOp({ t: 'del', id: d.wishdel }); return; }
  if (d.change) return doChange(S.editPick, d.change);
  if (d.changeteam != null && d.changeteam !== '') return doChangeTeam(+d.changeteam);
  if ('cancelEdit' in d) { S.editPick = null; renderPlayerList(); return; }
  if (d.edit != null && d.edit !== '') {
    const pk = S.picks[+d.edit];
    if (!pk || !(isAdmin() || canEditPick(pk))) return;
    S.editPick = pk.no; S.tab = 'players'; S.onlyAvail = true; $('#view').innerHTML = ''; render(); return;
  }
  if ('reveal' in d) return revealShow();
  if ('lottery' in d) return runLottery();
  if ('start' in d) {
    if (!(await confirmBox('드래프트를 시작합니다. 1순위부터 지명할 수 있게 됩니다.', '시작'))) return;
    return run('시작', () => updateDoc(doc(db, 'seasons', S.sid), { status: 'drafting', startedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  }
  if ('pause' in d) return run('일시 정지', () => updateDoc(doc(db, 'seasons', S.sid), { status: 'ready', updatedAt: serverTimestamp() }));
  if ('reset' in d) {
    if (!(await confirmBox('<b>드래프트 전체 초기화</b><br>이 시즌의 모든 지명이 지워집니다. 추첨 순번은 유지됩니다.', '초기화'))) return;
    return run('초기화', async () => {
      const sid = S.sid;
      // 순번을 먼저 되돌려(지명 불가 상태) 초기화 도중 새 지명이 끼어들지 못하게 한 뒤 지명을 지운다
      await updateDoc(doc(db, 'seasons', sid), { nextPick: 0, status: S.season.order?.length ? 'ready' : 'setup', updatedAt: serverTimestamp() });
      await deleteAllPicks(sid, S.boardOn);
      toast('초기화했습니다');
    });
  }
  if ('end' in d) {
    if (!(await confirmBox('<b>드래프트 종료</b><br>지금 오버롤로 이 시즌 결과를 고정합니다. 이후에는 결과 확인만 할 수 있습니다.', '종료'))) return;
    return run('종료', async () => {
      const b = writeBatch(db);
      b.set(doc(db, 'seasons', S.sid, 'snap', 'roster'), { p: S.roster, at: serverTimestamp() });
      b.update(doc(db, 'seasons', S.sid), { status: 'ended', endedAt: serverTimestamp(), updatedAt: serverTimestamp() });
      await b.commit();
      toast('드래프트를 종료했습니다');
    });
  }
  if ('newseason' in d) return newSeason();
  if ('delseason' in d) { if (!isAdmin()) return; return deleteSeason(); }
  if ('makecurrent' in d) return run('변경', async () => { await setDoc(doc(db, 'meta', 'app'), { currentSeason: S.sid }, { merge: true }); S.followCurrent = true; });
  if ('saveseason' in d) {
    const s = S.season;
    const name = $('#sName').value.trim() || s.name;
    const locked = (s.nextPick || 0) > 0 || s.status === 'ended';
    if (locked) return run('저장', () => updateDoc(doc(db, 'seasons', S.sid), { name, updatedAt: serverTimestamp() }));
    const rounds = Math.max(1, Math.min(30, parseInt($('#sRounds').value, 10) || s.rounds));
    const teams = $$('[data-team]').filter((x) => x.checked).map((x) => x.dataset.team);
    const balls = {};
    $$('[data-balls]').forEach((x) => { balls[x.dataset.balls] = Math.max(0, parseInt(x.value, 10) || 0); });
    const tb = Object.fromEntries(teams.map((id) => [id, balls[id] || 0]));
    const sameTeams = JSON.stringify([...teams].sort()) === JSON.stringify([...(s.teams || [])].sort());
    const sameBalls = sameTeams && teams.every((id) => (s.balls?.[id] || 0) === tb[id]);
    const upd = { name, rounds, teams, balls: tb, updatedAt: serverTimestamp() };
    if (s.order?.length) {
      if (sameTeams && sameBalls) upd.slots = buildSlots(s.order, rounds);
      else {
        if (!(await confirmBox('참가자 또는 공 개수가 바뀌어 기존 추첨 결과를 지웁니다.', '저장'))) return;
        Object.assign(upd, { order: [], slots: [], lottery: [], status: 'setup' });
      }
    }
    return run('저장', async () => { await updateDoc(doc(db, 'seasons', S.sid), upd); S.admSeasonFor = null; toast('시즌 설정을 저장했습니다'); });
  }
  if ('addmember' in d) {
    const name = $('#newName').value.trim();
    if (!name) return toast('이름을 입력하세요', true);
    return run('리그원 추가', async () => {
      const id = 'm' + randId(10);
      const b = writeBatch(db);
      b.set(doc(db, 'people', id), { name, createdAt: serverTimestamp() });
      b.set(doc(db, 'keys', randId(24)), { memberId: id, admin: false, createdAt: serverTimestamp() });
      await b.commit();
      $('#newName').value = '';
      toast(`${name} 추가 · 링크를 복사해 보내세요`);
    });
  }
  if (d.copy) {
    try { await navigator.clipboard.writeText(d.copy); toast('링크를 복사했습니다'); } catch { toast('복사 실패 · 칸을 길게 눌러 복사하세요', true); }
    return;
  }
  if (d.reissue) {
    const id = d.reissue;
    if (!(await confirmBox(`<b>${esc(nameOf(id))}</b> 링크를 새로 만듭니다. 예전 링크는 더 이상 쓸 수 없습니다.`, '재발급'))) return;
    return run('재발급', async () => {
      const olds = S.keys.filter((k) => k.memberId === id);
      const wasAdmin = olds.some((k) => k.admin);
      const nt = randId(24);
      const b = writeBatch(db);
      b.set(doc(db, 'keys', nt), { memberId: id, admin: wasAdmin, createdAt: serverTimestamp() });
      olds.forEach((k) => b.delete(doc(db, 'keys', k.id)));
      await b.commit();
      if (olds.some((k) => k.id === S.me.token)) {
        localStorage.setItem('draftToken', nt); S.token = nt;
        await setDoc(doc(db, 'sessions', S.user.uid), { token: nt });
        S.me.token = nt;
        await modal(`관리자 본인 링크가 바뀌었습니다. 꼭 저장해 두세요.<br><input class="mlink" readonly value="${esc(location.origin + location.pathname + '?k=' + nt)}">`);
      }
      toast('재발급했습니다');
    });
  }
  if (d.toggleadmin) {
    const k = S.keys.find((x) => x.id === d.toggleadmin);
    return run('권한 변경', () => updateDoc(doc(db, 'keys', k.id), { admin: !k.admin }));
  }
  if (d.delmember) {
    const id = d.delmember;
    if (!(await confirmBox(`<b>${esc(nameOf(id))}</b>을(를) 삭제합니다. 개인 링크가 막히고, 지난 시즌 기록의 이름은 남습니다.`, '삭제'))) return;
    return run('삭제', async () => {
      const b = writeBatch(db);
      S.keys.filter((k) => k.memberId === id).forEach((k) => b.delete(doc(db, 'keys', k.id)));
      b.update(doc(db, 'people', id), { removed: true });
      await b.commit();
    });
  }
  if ('preview' in d || 'saveteam' in d) {
    const team = $('#impTeam').value;
    const list = parseRosterText($('#impText').value, team);
    $('#impPreview').innerHTML = list.length
      ? `<div class="muted small">${TEAM_NAME[team]} · ${list.length}명 인식</div><div class="prev">${list.map((p) => `<span>${esc(p.n)} <i>${esc(p.pos)}</i> <b>${p.o}</b>${p.tw ? ' 2W' : ''}</span>`).join('')}</div>`
      : '<div class="bad small">인식한 선수가 없습니다. 한 줄에 "이름 포지션 오버롤" 형식인지 확인하세요.</div>';
    if (!('saveteam' in d) || !list.length) return;
    if (!(await confirmBox(`${TEAM_NAME[team]} 명단을 ${list.length}명으로 교체합니다.`, '저장'))) return;
    return run('명단 저장', async () => {
      const p = {};
      for (const [id, v] of Object.entries(S.roster)) if (v.t !== team) p[id] = v;
      for (const x of list) { const { id, ...v } = x; p[id] = v; }
      await saveRoster(p);
      $('#impText').value = '';
      toast(`${TEAM_NAME[team]} ${list.length}명 저장`);
    });
  }
  if ('exportjson' in d) {
    const arr = Object.entries(S.roster).map(([id, p]) => ({ id, name: p.n, pos: p.pos, ovr: p.o, team: p.t, twoWay: !!p.tw }));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(arr, null, 1)], { type: 'application/json' }));
    a.download = `2k-roster-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  }
});

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushWish(); });
window.addEventListener('pagehide', flushWish);

/* ───────── 구독 ───────── */
function stopLegacyPicks() { if (S.picksSub) { S.picksSub(); S.picksSub = null; } }
function stopSeasonDoc() { if (S.seasonDocSub) { S.seasonDocSub(); S.seasonDocSub = null; } }

/* 시즌 문서는 시즌 목록 구독에서 꺼내 쓴다(같은 문서를 두 번 구독하지 않아 지명 1번당 읽기 1회 절약).
   목록에 없을 때(삭제된 시즌, createdAt 이 아직 없는 시즌 등)만 예전처럼 시즌 문서를 따로 구독한다 */
function syncSeason() {
  if (!S.sid || !S.seasonsLoaded) return;
  const s = S.seasons.find((x) => x.id === S.sid);
  if (s) { stopSeasonDoc(); S.season = s; return; }
  if (S.seasonDocSub) return;
  S.season = null;
  const sid = S.sid;
  S.seasonDocSub = onSnapshot(doc(db, 'seasons', sid), (d) => {
    if (S.sid !== sid || S.seasons.some((x) => x.id === sid)) return;
    S.season = d.exists() ? { id: d.id, ...d.data() } : null;
    render();
  });
}

/* 옛 시즌(요약 문서 없음)을 관리자 화면이 열면 picks 컬렉션으로 요약 문서를 1회 만든다.
   트랜잭션이 시즌 문서와 모든 픽 문서를 읽으므로, 그 사이 지명·수정·초기화가 끼면 처음부터 다시 읽어 만든다 */
async function rebuildBoard(sid) {
  if (S.rebuilding === sid) return;
  S.rebuilding = sid;
  try {
    await runTransaction(db, async (tx) => {
      const ref = boardRef(sid);
      const bd = await tx.get(ref);
      const ss = await tx.get(doc(db, 'seasons', sid));
      if (bd.exists() || !ss.exists()) return;
      const list = await getDocs(collection(db, 'seasons', sid, 'picks'));
      const cur = await Promise.all(list.docs.map((d) => tx.get(d.ref)));
      const p = {};
      for (const d of cur) if (d.exists()) p[d.id] = d.data();
      tx.set(ref, { p });
    });
  } catch (e) {
    console.warn('요약 문서 만들기 실패', e);
  } finally {
    if (S.rebuilding === sid) S.rebuilding = null;
  }
}

function stopWish() {
  flushWish(); // 저장 전 수정은 그 시즌 경로로 바로 저장
  if (S.wishSub) { S.wishSub(); S.wishSub = null; }
  clearTimeout(S.wishTimer); S.wishTimer = null;
  Object.assign(S, { wish: [], wishKey: null, wishBase: [], wishV: 0, wishOps: [], wishTry: 0 });
}
/* MY BOARD: 개인 링크가 있으면 이 시즌의 내 문서 1개만 구독한다(다른 사람 문서는 읽지 않음, 규칙도 본인만 허용) */
function subscribeWish(sid) {
  if (!S.me) return;
  const key = [sid, S.me.memberId];
  S.wishKey = key;
  S.wishSub = onSnapshot(wishRef(sid, S.me.memberId), (d) => {
    if (S.wishKey !== key) return;
    const x = d.exists() ? d.data() : {};
    S.wishBase = Array.isArray(x.ids) ? x.ids : [];
    S.wishV = Number.isInteger(x.v) ? x.v : 0;
    S.wish = wishApply(S.wishBase, S.wishOps); // 저장 전인 내 수정은 최신 목록 위에 다시 얹는다
    render();
  }, (e) => console.warn('MY BOARD 구독 실패', e.code || e));
}

function setSeason(sid) {
  S.seasonSubs.forEach((u) => u());
  S.seasonSubs = [];
  stopLegacyPicks();
  stopSeasonDoc();
  stopWish();
  S.sid = sid; S.season = null; S.picks = {}; S.snap = null; S.editPick = null; S.admSeasonFor = null; S.boardOn = false;
  if (!sid) { render(); return; }
  syncSeason();
  subscribeWish(sid);
  S.seasonSubs.push(onSnapshot(boardRef(sid), (d) => {
    if (d.exists()) {
      stopLegacyPicks();
      S.boardOn = true;
      S.picks = picksFromBoard(d.data().p);
      render();
      return;
    }
    // 요약 문서가 없는 옛 시즌: 예전처럼 picks 컬렉션을 구독한다
    S.boardOn = false;
    if (!S.picksSub) {
      S.picksSub = onSnapshot(collection(db, 'seasons', sid, 'picks'), (qs) => {
        if (S.sid !== sid || S.boardOn) return;
        S.picks = {};
        qs.forEach((x) => { S.picks[x.data().no] = x.data(); });
        render();
      });
    }
    if (isAdmin() && !d.metadata.fromCache) rebuildBoard(sid);
  }));
  S.seasonSubs.push(onSnapshot(doc(db, 'seasons', sid, 'snap', 'roster'), (d) => { S.snap = d.exists() ? d.data().p : null; render(); }));
}

function subscribeAll() {
  onSnapshot(doc(db, 'meta', 'app'), (d) => {
    S.app = d.exists() ? d.data() : {};
    if (S.followCurrent && S.app.currentSeason !== S.sid) setSeason(S.app.currentSeason || null);
    else render();
  });
  onSnapshot(collection(db, 'people'), (qs) => { S.people = {}; qs.forEach((d) => (S.people[d.id] = d.data())); render(); });
  onSnapshot(doc(db, 'roster', 'current'), (d) => { S.roster = d.exists() ? d.data().p || {} : {}; S.rosterAt = d.exists() ? d.data().at : null; render(); });
  onSnapshot(query(collection(db, 'seasons'), orderBy('createdAt', 'desc')), (qs) => {
    S.seasons = qs.docs.map((d) => ({ id: d.id, ...d.data() }));
    S.seasonsLoaded = true;
    if (S.sid) { syncSeason(); render(); } else renderTop();
  });
  if (isAdmin()) {
    S.keysSub = onSnapshot(collection(db, 'keys'), (qs) => { S.keys = qs.docs.map((d) => ({ id: d.id, ...d.data() })); if (S.tab === 'admin') renderAdminLive(); });
  }
}

/* ───────── 최초 관리자 설정 (?setup) ───────── */
async function setupFlow() {
  const st = await getDoc(doc(db, 'meta', 'setup'));
  if (st.exists()) { toast('이미 설정이 끝났습니다'); return false; }
  $('#view').innerHTML = `<section class="card setup"><h3 class="card-title">FIRST-TIME SETUP</h3>
    <p>처음 한 번만 하는 관리자 설정입니다. 이 브라우저가 관리자 링크를 받습니다.</p>
    <label class="block">관리자 이름(닉네임)<input id="adminName" placeholder="예: Shai"></label>
    <button class="btn gold" id="doSetup">관리자 만들기</button></section>`;
  $('#hero').innerHTML = '<div class="stage"><div class="eyebrow">NBA 2K KOREA LEAGUE</div><div class="otc">WELCOME</div></div>';
  return new Promise((resolve) => {
    $('#doSetup').onclick = () => run('설정', async () => {
      const name = $('#adminName').value.trim();
      if (!name) return toast('이름을 입력하세요', true);
      const token = randId(24), id = 'm' + randId(10);
      const b = writeBatch(db);
      b.set(doc(db, 'people', id), { name, createdAt: serverTimestamp() });
      b.set(doc(db, 'keys', token), { memberId: id, admin: true, createdAt: serverTimestamp() });
      b.set(doc(db, 'meta', 'app'), { currentSeason: null });
      b.set(doc(db, 'sessions', S.user.uid), { token });
      b.set(doc(db, 'meta', 'setup'), { token, at: serverTimestamp() });
      await b.commit();
      localStorage.setItem('draftToken', token);
      S.token = token;
      const link = location.origin + location.pathname + '?k=' + token;
      await modal(`<b>관리자 링크</b>입니다. 잃어버리면 권한을 되찾기 어려우니 꼭 저장하세요.<br><input class="mlink" readonly value="${esc(link)}">`, [{ label: '저장했습니다', value: true }]);
      history.replaceState(null, '', location.pathname);
      resolve(true);
    });
  });
}

/* ───────── 시작 ───────── */
async function boot() {
  if (!configured) {
    $('#view').innerHTML = '<div class="empty">Firebase 설정이 아직 없습니다 (firebase-config.js).</div>';
    $('#hero').innerHTML = '<div class="stage"><div class="eyebrow">NBA 2K KOREA LEAGUE</div><div class="otc">COMING SOON</div></div>';
    return;
  }
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  const params = new URLSearchParams(location.search);
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && params.has('emu')) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    window.__S = S; // 로컬 에뮬레이터 시험 전용(배포 주소에서는 실행되지 않음)
  }
  const k = params.get('k');
  if (k) {
    localStorage.setItem('draftToken', k);
    S.token = k;
    params.delete('k');
    history.replaceState(null, '', location.pathname + (params.toString() ? '?' + params : ''));
  }
  S.user = await new Promise((resolve, reject) => {
    const off = onAuthStateChanged(auth, (u) => { if (u) { off(); resolve(u); } });
    signInAnonymously(auth).catch(reject);
  }).catch((e) => { $('#view').innerHTML = `<div class="empty">로그인 실패: ${esc(e.message)}</div>`; return null; });
  if (!S.user) return;

  if (params.has('setup')) await setupFlow();

  if (S.token) {
    try {
      const sref = doc(db, 'sessions', S.user.uid);
      const ss = await getDoc(sref);
      if (!ss.exists() || ss.data().token !== S.token) await setDoc(sref, { token: S.token });
      const kd = await getDoc(doc(db, 'keys', S.token));
      if (kd.exists()) S.me = { ...kd.data(), token: S.token };
    } catch (e) {
      console.warn(e);
      toast('개인 링크가 만료됐거나 잘못됐습니다 · 관전 모드로 봅니다', true);
      localStorage.removeItem('draftToken');
      S.token = null;
    }
  }
  $('#view').innerHTML = '';
  subscribeAll();
  render();
}
boot();
