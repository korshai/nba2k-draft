# NBA 2K Korea League · Fantasy Draft

정적 사이트(GitHub Pages) + Firebase Spark(무료: 익명 로그인 + Firestore). 서버 코드·Cloud Functions·결제 없음.

## 파일
- `index.html`, `style.css`, `app.js`: 사이트 본체
- `firebase-config.js`: Firebase 웹 앱 설정 (배포 때 실제 값으로 교체)
- `firestore.rules`: 권한 규칙. 리그원은 자기 차례에만 지명할 수 있고, 다음 순번이 뽑기 전까지 자기 픽을 바꿀 수 있음. 나머지는 관리자만 가능
- `firebase.json`: 규칙 배포 설정

## 배포 순서 (Claude Code가 진행, Shai는 로그인·허용만)
1. Firebase 프로젝트 만들기(Spark). Firestore 위치 `asia-northeast3`, Authentication에서 **익명 로그인 켜기**
2. 웹 앱을 등록하고 설정값을 `firebase-config.js`에 넣기
3. `firebase deploy --only firestore:rules`
4. GitHub 공개 저장소 `nba2k-draft`에 이 폴더를 올리고 Pages 켜기(main / root)
5. Firebase Authentication의 승인된 도메인에 `아이디.github.io` 추가
6. `https://아이디.github.io/nba2k-draft/?setup` 접속 → 관리자 이름 입력 → 나오는 **관리자 링크를 저장**(최초 1회만 가능)

## 운영
- 관리 탭 → LEAGUE MEMBERS에서 리그원을 추가하고 개인 링크를 카톡으로 보냄(가입 필요 없음)
- 링크 없이 들어온 사람은 관전 모드(보드·명단·팀 보기만)
- 시즌 설정: 참가자, 추첨공 개수, 팀별 선발 인원(라운드 수) → 순번 추첨(공 개수 가중, 뽑힌 사람 공 제외) → 드래프트 시작(스네이크)
- NBA 소속팀: 1라운드 지명 때 선수와 함께 30개 팀 중 하나를 고름(팀당 1명, 먼저 고른 사람 우선). 다음 순번 전까지 본인이 바꿀 수 있고, 관리자는 언제든 바꿀 수 있음(보드에서 1라운드 픽 → "NBA 팀만 변경")
- 픽 수정(관리자): DRAFT BOARD에서 픽을 누르고 다른 선수 선택 → 원래 선수는 남은 선수로 돌아감
- 종료: 그 시점 오버롤을 시즌 기록에 고정. 다음 시즌은 최신 오버롤로 시작하고 지난 시즌은 당시 오버롤로 보임
- MY BOARD(개인 드래프트 보드): 추첨이 끝나 순번이 생기면 참가 리그원에게만 `MY BOARD` 탭이 보임. PLAYERS 각 줄의 "담기"로 담고 다시 누르면("담김") 뺌. MY BOARD에서 ▲▼로 순서, "빼기"로 삭제. 자기 차례(또는 관리자)면 PLAYERS와 같은 지명 버튼이 나오고 같은 지명 함수를 씀(1라운드는 NBA 팀 선택 포함). 이미 뽑힌 선수는 화면에서만 숨기고, 픽 수정으로 풀리면 다시 보임
  - 저장: `seasons/{sid}/wish/{memberId}` = `{ids, at}` (최대 300명). 규칙상 본인만 읽고 씀(관리자도 남의 보드는 못 읽음, 목록 조회 불가). 종료된 시즌은 탭이 숨고 저장 거부. 3초 동안 더 고치지 않으면(길어도 10초 뒤) 모아서 저장, 실패하면 알림
  - 같은 링크로 두 기기에서 고쳐도 사라지지 않음: 수정을 동작(담기·빼기·자리 바꾸기)으로 모아 최신 목록 위에 다시 얹어 저장. 문서의 버전 `v`는 서버 값+1만 허용되므로 옛 목록으로 덮어쓰는 저장은 거부되고, 그쪽 기기가 최신 목록을 받아 다시 저장한다
  - 관리자가 리그원 개인 링크로 열면 그 리그원의 보드로 대리 지명 가능. 초기화·재추첨해도 보드는 남고, 시즌 삭제 때 함께 지워짐
- 시즌 삭제(관리자만): 위쪽 시즌 선택에서 지울 시즌을 고르고 ADMIN → DRAFT CONTROL → "이 시즌 삭제" → 시즌 이름을 그대로 입력. 추첨·지명·NBA 소속팀·종료 기록이 모두 지워지고 되돌릴 수 없음. 리그원과 2K 명단은 남음. 진행 시즌을 지우면 남은 시즌 중 가장 최근 것이 진행 시즌이 됨(남은 시즌이 없으면 "첫 시즌 만들기")

## 2K 오버롤 넣기
2kratings는 Cloudflare 봇 차단이 걸려 있어 자동 수집은 넣지 않았다.
- 관리 탭 → 2K RATINGS: 팀을 고르고 2kratings 팀 페이지의 표를 복사해 붙여 넣기(한 줄에 `이름 포지션 오버롤`). 미리보기로 확인 후 저장
- 또는 JSON 가져오기: `[{"name":"…","pos":"PG/SG","ovr":97,"team":"OKC","twoWay":false}]` (team은 약자 또는 영문 팀명, FA는 "FA")
- 드래프트 중 고친 오버롤은 모든 화면에 바로 반영됨

## 무료 한도 (Spark)
Firestore 읽기 5만/일, 쓰기 2만/일.
- 지명 기록은 `seasons/{sid}/picks`(지명 1개 = 문서 1개)와 함께, 화면용 요약 문서 `seasons/{sid}/board/main`(`p.{번호}` = 그 픽 내용)에 같은 batch로 저장한다. 보안 규칙이 요약 칸과 picks 문서가 같은지 검사한다
- 화면은 picks 컬렉션 대신 요약 문서 1개만 구독 → 접속 1번 약 30회(리그원 25명 기준, 픽 수와 무관), 켜 둔 화면은 지명 1번당 2회
- 요약 문서가 없는 옛 시즌은 picks 컬렉션을 직접 읽어 그대로 보이고, 관리자가 그 시즌을 열면 요약 문서를 1회 만든다
- MY BOARD(에뮬레이터 실측): 저장 1번 = 쓰기 1 + 규칙 읽기 3(sessions·keys·seasons) + 그 보드를 켜 둔 기기마다 1(규칙 재평가가 과금되면 기기당 +2). 관전·다른 리그원 화면은 0. 리그원 접속 1번에 자기 보드 문서 +1, 기존 구독은 그대로
  - 25명 × 하루 100번 수정 기준 추가 읽기: 수정마다 3초 넘게 쉬는 최악(저장 2,500번) 1대 10,000~15,000 / 2대 12,500~22,500, 10번씩 몰아 고치는 경우(저장 250번) 1대 1,000~1,500 / 2대 1,250~2,250
- 오프라인 저장(persistence)은 쓰지 않음
- 배포 순서: 규칙 먼저(`firebase deploy --only firestore:rules`), 그다음 사이트. `index.html`의 `app.js?v=` 값을 바꿔 캐시된 옛 화면을 막는다

## 되돌리기 (요약 문서 변경 6e20e27 취소)
사이트를 먼저 되돌리고 바로 이어서 규칙을 되돌린다(PowerShell, 한 줄씩).
```powershell
cd "C:\Users\yucha\thunderup\결과물\nba2k-draft"
git revert --no-edit 6e20e27
git push
firebase deploy --only firestore:rules --project nba2k-draft-korshai
```
- 사이트를 되돌린 뒤에는 브라우저 캐시 때문에 최대 10분 정도 새 화면이 남을 수 있다. 그동안 지명이 거부되면 새로고침하라고 안내한다
- 되돌린 동안 옛 코드로 지명하면 `seasons/{sid}/board/main`이 갱신되지 않는다. 나중에 다시 배포하기 전에 해당 시즌의 `board/main`을 지워야 한다(관리자가 열면 새로 만들어짐)

## 되돌리기 (MY BOARD, 커밋 f462681 + 492ff9a)
사이트를 먼저 되돌리고 이어서 규칙을 되돌린다(PowerShell, 한 줄씩).
```powershell
cd "C:\Users\yucha\thunderup\결과물\nba2k-draft"
git revert --no-edit 492ff9a f462681
git push
firebase deploy --only firestore:rules --project nba2k-draft-korshai
```
- 옛 사이트는 wish 문서를 쓰지 않으므로 지명에는 영향 없음. 남은 `seasons/{sid}/wish/*` 문서는 쓰이지 않으며, 옛 사이트로 시즌을 지우면 wish 문서는 남으니 필요하면 콘솔에서 지운다
