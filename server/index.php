<?php
// 홈 화면 앱(PWA)
const PWA = '<link rel="manifest" href="manifest.webmanifest"><link rel="apple-touch-icon" href="apple-touch-icon.png"><link rel="icon" href="icon-192.png">' .
    '<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="경기분석"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">' .
    '<script>if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js")</script>';

// 휴대폰 페이지: 비밀번호 확인 후 DB에서 데이터를 읽어 페이지에 넣어 보여줌
// ?p=soccer(기본) | nba | draw,  ?logout
require __DIR__ . '/_config.php';
header('Content-Type: text/html; charset=utf-8');
header('X-Frame-Options: DENY');
header('Cache-Control: no-store');

$COOKIE = 'lv_auth';
$token = hash_hmac('sha256', 'live-ok', VIEW_KEY);   // 비밀번호가 바뀌면 자동으로 로그아웃됨
$cookieOpt = ['path' => '/live/', 'secure' => true, 'httponly' => true, 'samesite' => 'Lax'];

if (isset($_GET['logout'])) {
    setcookie($COOKIE, '', ['expires' => 1] + $cookieOpt);
    header('Location: ./');
    exit;
}

$authed = hash_equals($token, $_COOKIE[$COOKIE] ?? '');
if (!$authed) {
    $err = '';
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        $calc = hash_pbkdf2('sha512', (string)($_POST['pw'] ?? ''), VIEW_SALT, VIEW_ITER, 64);
        if (hash_equals(VIEW_KEY, $calc)) {
            $days = !empty($_POST['keep']) ? 180 : 0;
            setcookie($COOKIE, $token, ['expires' => $days ? time() + 86400 * $days : 0] + $cookieOpt);
            header('Location: ' . ($_SERVER['REQUEST_URI'] ?: './'));
            exit;
        }
        sleep(1);
        $err = '비밀번호가 틀렸어요';
    }
    ?><!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#08201a"><title>경기 분석</title><?= PWA ?>
<style>body{margin:0;font-family:-apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;background:linear-gradient(160deg,#0f3d2e,#08201a);color:#fff;display:flex;min-height:100vh;align-items:center;justify-content:center}
form{width:280px;text-align:center}input,button{width:100%;padding:15px;border-radius:14px;border:0;font-size:16px;margin-top:10px;box-sizing:border-box}
button{background:#10b981;color:#fff;font-weight:700}.m{color:#fca5a5;font-size:13px;min-height:18px;margin-top:8px}</style></head>
<body><form method="post"><div style="font-size:40px">⚽🏀</div><h2>경기 분석</h2>
<input name="pw" type="password" placeholder="비밀번호" autocomplete="current-password" autofocus>
<label style="font-size:13px;display:block;margin-top:10px"><input name="keep" type="checkbox" value="1" checked style="width:auto"> 이 기기에서 기억하기</label>
<button>열기</button><div class="m"><?= htmlspecialchars($err) ?></div></form></body></html><?php
    exit;
}

// ---------- DB에서 읽기 ----------
$db = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS,
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
function snap($db, $name) {
    $st = $db->prepare("SELECT body FROM lv_snapshots WHERE name = ?");
    $st->execute([$name]);
    $b = $st->fetchColumn();
    return $b === false ? null : json_decode($b, true);
}
function picks($db, $sport) {
    $st = $db->prepare("SELECT body, win FROM lv_picks WHERE sport = ? ORDER BY id");
    $st->execute([$sport]);
    $out = [];
    foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $r) $out[] = json_decode($r['body'], true);
    return $out;
}
$J = fn($v) => json_encode($v, JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP);

$p = $_GET['p'] ?? 'picks';
$files = ['soccer' => 'index.html', 'nba' => 'nba.html', 'draw' => 'draw.html'];

// 긴 팀 이름 → 짧게 (휴대폰용)
// 베트맨 표기 (축구: 띄어쓰기 없이 앞 5글자 + 베트맨 고유 표기). 틀린 게 있으면 여기서 고치면 됨
$BETMAN = ['요코하마 FC' => '요코FC', '헐 시티' => '헐시티', '맨체스터 유나이티드' => '맨체스U', '크리스털 팰리스' => 'C팰리스', '노팅엄 포레스트' => '노팅엄', '애스턴 빌라' => 'A빌라', '맨체스터 시티' => '맨체스C', '브리스톨 시티' => '브리스톨', '셰필드 유나이티드' => '셰필드U', '라요 바예카노' => '라요', '라싱 산탄데르' => '라싱', '아틀레티코 마드리드' => 'AT마드리', '레알 베티스' => '레알베티', '레알 소시에다드' => '레알소시', '아틀레틱 빌바오' => 'A빌바오', '셀타 비고' => '셀타비고', '레알 마드리드' => 'R마드리', '바이에른 뮌헨' => 'B뮌헨', '슈투트가르트' => '슈투트가르', '엘버스베르크' => '엘버스베르', '묀헨글라트바흐' => '묀헨글라트', '우니온 베를린' => '우니온베', '프랑크푸르트' => '프랑크푸르', '프라이부르크' => '프라이부르', '베르더 브레멘' => '브레멘', '아우크스부르크' => '아우크스부', 'AC 밀란' => 'AC밀란', 'AS 로마' => 'AS로마', 'NEC 네이메헌' => 'NEC', '고어헤드 이글스' => '고어헤드', '빌럼 II' => '빌럼II', '포르튀나 시타르트' => '시타르트', 'AZ 알크마르' => 'AZ', '스파르타 로테르담' => '스파르타', 'PEC 즈볼레' => '즈볼레', '스트라스부르' => '스트라스부', '파리 FC' => '파리FC', '파리 생제르맹' => '파리SG', '요코하마 F. 마리노스' => '요코마리', '가시마 앤틀러스' => '가시마A', '감바 오사카' => 'G오사카', '우라와 레즈' => '우라와', '아비스파 후쿠오카' => '후쿠오카', '비셀 고베' => '고베', '세레소 오사카' => 'C오사카', '파지아노 오카야마' => '오카야마', 'FC 도쿄' => 'FC도쿄', '마치다 젤비아' => '마치다Z', '가시와 레이솔' => '가시와R', '미토 홀리호크' => '미토', '나고야 그램퍼스' => '나고야', '시미즈 에스펄스' => '시미즈S', '산프레체 히로시마' => '산프히로', '제프 지바' => '지바', '도쿄 베르디' => '도쿄V', '가와사키 프론탈레' => '가와사키', 'V-바렌 나가사키' => '나가사키', '교토 상가' => '교토'];
$SHORT = $BETMAN + ['LA 레이커스' => 'LA레이커', 'LA 클리퍼스' => 'LA클리퍼'];
// 베트맨식 이름: 표에 있으면 그대로, NBA는 도시 이름(5글자 이내), 축구는 띄어쓰기 없이 앞 5글자
function bm($t, $sport = 'soccer') {
    global $SHORT;
    if (isset($SHORT[$t])) return $SHORT[$t];
    if ($sport === 'nba') { $p = explode(' ', $t); $t = count($p) > 1 ? implode('', array_slice($p, 0, -1)) : $t; }
    return mb_substr(str_replace(' ', '', $t), 0, 5);
}

// 모든 페이지 위에 붙는 메뉴
function topnav($cur) {   // 이름은 그대로지만 이제 화면 아래 고정 메뉴
    $items = ['picks' => ['./', '⭐', '추천'], 'combo' => ['?p=combo', '🎯', '조합'], 'betman' => ['?p=betman', '🎰', '베트맨'], 'soccer' => ['?p=soccer', '⚽', '축구'], 'nba' => ['?p=nba', '🏀', 'NBA'], 'draw' => ['?p=draw', '🤝', '무승부']];
    $h = '<style>body{padding-bottom:calc(66px + env(safe-area-inset-bottom))!important}' .
        '.bnav{position:fixed;left:0;right:0;bottom:0;z-index:50;display:flex;background:#111827;border-top:1px solid #1f2937;padding:6px 4px calc(6px + env(safe-area-inset-bottom));font:12px -apple-system,\'Apple SD Gothic Neo\',\'Malgun Gothic\',sans-serif}' .
        '.bnav a{flex:1;display:flex;flex-direction:column;align-items:center;gap:1px;text-decoration:none;color:#9ca3af;padding:4px 0;border-radius:10px}' .
        '.bnav a i{font-style:normal;font-size:21px;line-height:1.15;filter:grayscale(.6);opacity:.75}.bnav a.on{color:#fff;font-weight:700;background:#10b98122}.bnav a.on i{filter:none;opacity:1}' .
        '#lvI{position:fixed;top:10px;right:10px;z-index:40;display:none;text-decoration:none;padding:6px 11px;border-radius:999px;background:#f59e0b;color:#111;font:800 12.5px -apple-system,\'Malgun Gothic\',sans-serif;box-shadow:0 2px 8px #0004}</style>';
    $h .= '<a id="lvI" href="#">📲 앱 설치</a><div class="bnav">';
    foreach ($items as $k => [$href, $ic, $label]) $h .= '<a href="' . $href . '"' . ($k === $cur ? ' class="on"' : '') . '><i>' . $ic . '</i>' . $label . '</a>';
    return $h . '</div>' . INSTALL_UI;
}
// 앱 설치 버튼 동작: 안드로이드는 바로 설치 창, 아이폰은 방법 안내. 앱으로 열었으면 버튼 숨김
const INSTALL_UI = <<<'HTML'
<div id="lvM" style="display:none;position:fixed;inset:0;z-index:99;background:#000a;align-items:flex-end;justify-content:center;font:15px/1.5 -apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif" onclick="if(event.target===this)this.style.display='none'">
<div style="background:#fff;color:#111827;width:100%;max-width:480px;border-radius:18px 18px 0 0;padding:20px 20px 28px">
<div style="display:flex;align-items:center;gap:12px;margin-bottom:12px"><img src="icon-192.png" width="52" height="52" style="border-radius:12px"><div><b style="font-size:17px">경기분석 앱 설치</b><div style="color:#6b7280;font-size:13px">홈 화면에 아이콘이 생기고 앱처럼 열려요</div></div></div>
<div id="lvMi"></div>
<button onclick="document.getElementById('lvM').style.display='none'" style="width:100%;margin-top:14px;padding:13px;border:0;border-radius:12px;background:#111827;color:#fff;font-size:15px;font-weight:700">닫기</button></div></div>
<script>(function(){
var st=window.matchMedia('(display-mode: standalone)').matches||navigator.standalone;if(st)return;
var b=document.getElementById('lvI'),m=document.getElementById('lvM'),mi=document.getElementById('lvMi'),dp=null;
var ua=navigator.userAgent,ios=/iPhone|iPad|iPod/.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1),inapp=/KAKAOTALK|NAVER|Instagram|FBAN|Line\//i.test(ua);
var step=function(n,t){return '<div style="display:flex;gap:10px;align-items:flex-start;margin:9px 0"><span style="flex:none;width:24px;height:24px;border-radius:50%;background:#10b981;color:#fff;font-weight:800;font-size:13px;display:flex;align-items:center;justify-content:center">'+n+'</span><span>'+t+'</span></div>'};
b.style.display='inline-block';
window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();dp=e;});
window.addEventListener('appinstalled',function(){b.style.display='none';m.style.display='none';});
b.onclick=function(e){e.preventDefault();
 if(dp){dp.prompt();dp.userChoice.then(function(){dp=null;});return;}
 if(inapp) mi.innerHTML=step(1,'지금은 카톡·네이버 같은 <b>앱 안의 브라우저</b>예요.')+step(2,'오른쪽 위(또는 아래) 메뉴에서 <b>'+(ios?'Safari로 열기':'다른 브라우저(Chrome)로 열기')+'</b>를 눌러 주세요.')+step(3,'열린 화면에서 <b>📲 앱 설치</b>를 다시 눌러 주세요.');
 else if(ios) mi.innerHTML=step(1,'화면 아래(또는 위) <b>공유 버튼</b> <span style="display:inline-block;border:1.5px solid #2563eb;color:#2563eb;border-radius:5px;padding:0 5px;font-weight:700">□↑</span> 을 눌러요.')+step(2,'목록을 내려서 <b>홈 화면에 추가</b> ➕ 를 눌러요.')+step(3,'오른쪽 위 <b>추가</b>를 누르면 끝!')+'<div style="color:#6b7280;font-size:12px;margin-top:6px">아이폰은 <b>Safari</b>에서 해야 해요.</div>';
 else mi.innerHTML=step(1,'오른쪽 위 <b>⋮ 메뉴</b>를 눌러요.')+step(2,'<b>앱 설치</b> 또는 <b>홈 화면에 추가</b>를 눌러요.')+step(3,'<b>설치</b>를 누르면 끝!')+'<div style="color:#6b7280;font-size:12px;margin-top:6px">삼성 인터넷은 아래 메뉴 ≡ → 현재 페이지 추가 → 홈 화면.</div>';
 m.style.display='flex';};
})();</script>
HTML;

// ---------- 📊 과거 검증 (backtest.mjs 가 만든 정적 페이지) ----------
if ($p === 'my') require __DIR__ . '/my.php';   // 📝 내 추천 (안에서 exit)
if ($p === 'bt' || $p === 'betman') {   // 📊 과거 검증 / 🎰 베트맨 (정적 페이지)
    $h = @file_get_contents(__DIR__ . '/tpl/' . ($p === 'bt' ? 'backtest.html' : 'betman.html'));
    if ($h === false) { echo '아직 없음'; exit; }
    echo str_replace('</body>', topnav($p === 'bt' ? 'picks' : 'betman') . '</body>', str_replace('<head>', '<head>' . PWA, $p === 'bt' ? strtr($h, $BETMAN) : $h));
    exit;
}
// ---------- ⭐ 전체 추천 (모든 종목 추천을 한 곳에) ----------
if ($p === 'picks' || $p === 'combo') {
    $rows = $db->query("SELECT sport, kind, slate, body, win FROM lv_picks ORDER BY slate DESC, id")->fetchAll(PDO::FETCH_ASSOC);
    $CAT = ['soccer|pick' => ['⚽ 축구', '#2563eb'], 'soccer|upset' => ['⚽ 역배', '#ea580c'], 'nba|pick' => ['🏀 NBA', '#7c3aed'],
            'nba|upset' => ['🏀 역배', '#ea580c'], 'mid|mid' => ['💰 1.7+', '#ca8a04'], 'draw|draw' => ['🤝 무승부', '#0d9488']];
    // 휴대폰용 짧은 팀 이름
    $short = fn($t, $sport) => bm($t, $sport === 'nba' ? 'nba' : 'soccer');
    $items = []; $combos = [];
    foreach ($rows as $r) {
        $b = json_decode($r['body'], true);
        $s = $r['sport'];
        if ($s === 'combo') { $b['win'] = $r['win'] === null ? null : (bool)$r['win']; $combos[$r['slate']][] = $b; continue; }
        if ($s === 'mid') {   // 💰 배당 1.7+ (축구·NBA 섞임)
            $src = $b['src'] ?? 'soccer';
            $items[] = ['cat' => 'mid|mid', 'slate' => $r['slate'], 'when' => $b['when'] ?? '', 'league' => $b['lname'] ?? '',
                'home' => $short($b['home'] ?? '', $src), 'away' => $short($b['away'] ?? '', $src),
                'pickSide' => ($b['side'] ?? '') === ($b['home'] ?? null) ? 'H' : 'A', 'pick' => $short($b['side'] ?? '', $src) . ' 승',
                'model' => $b['model'] ?? null, 'odd' => (float)($b['odd'] ?? 0), 'score' => ($b['hs'] ?? null) === null ? '' : $b['hs'] . ':' . $b['as'],
                'pred' => isset($b['pred']) ? str_replace('-', ':', $b['pred']) : '', 'win' => $r['win'] === null ? null : (bool)$r['win'], 'test' => !empty($b['test'])];
            continue;
        }
        $hs = $s === 'nba' ? ($b['hs'] ?? null) : ($b['hg'] ?? null);
        $as = $s === 'nba' ? ($b['as'] ?? null) : ($b['ag'] ?? null);
        $side = $b['side'] ?? '';
        $items[] = [
            'cat' => $s . '|' . $r['kind'], 'slate' => $r['slate'],
            'when' => $s === 'nba' ? substr($b['kdate'] ?? '', 5) . ' ' . ($b['ktime'] ?? '') : substr($b['date'] ?? '', 5) . ' ' . str_replace(' (한국시간)', '', $b['time'] ?? ''),
            'league' => $s === 'nba' ? 'NBA' : ($b['lname'] ?? ''),
            'home' => $short($b['home'] ?? '', $s), 'away' => $short($b['away'] ?? '', $s),
            'pickSide' => $s === 'draw' ? 'D' : ($side === ($b['home'] ?? null) ? 'H' : 'A'),
            'pick' => $s === 'draw' ? '무승부' : $short($side, $s) . ' 승',
            'model' => $s === 'draw' ? ($b['pD'] ?? null) : ($b['model'] ?? null),
            'odd' => (float)($b['odd'] ?? 0),
            'score' => $hs === null ? '' : "$hs:$as",
            'pred' => isset($b['pred']) ? str_replace('-', ':', $b['pred']) : '',
            'win' => $r['win'] === null ? null : (bool)$r['win'],
            'test' => !empty($b['test']),
        ];
    }
    $stat = function ($list) {
        $f = array_filter($list, fn($x) => $x['win'] !== null && empty($x['test'])); // 🧪 테스트(경기 시작 후 추천)는 성적에서 뺌
        $w = count(array_filter($f, fn($x) => $x['win']));
        $pr = array_sum(array_map(fn($x) => $x['win'] ? $x['odd'] - 1 : -1, $f));
        return ['n' => count($list), 'f' => count($f), 'w' => $w, 'pr' => $pr];
    };
    $e = fn($s) => htmlspecialchars((string)$s, ENT_QUOTES);
    $pct = fn($x) => $x === null ? '-' : round($x * 100) . '%';
    $sg = fn($x) => ($x > 0 ? '+' : '') . number_format($x, 2);
    $tot = $stat($items);
    ?><!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#111827"><title>전체 추천</title><?= PWA ?>
<style>
:root{--bg:#f3f4f6;--card:#fff;--ink:#111827;--mut:#6b7280;--line:#e5e7eb;--good:#059669;--bad:#dc2626;--hl:#ecfdf5}
@media(prefers-color-scheme:dark){:root{--bg:#0b0d12;--card:#161a22;--ink:#f3f4f6;--mut:#9ca3af;--line:#262b36;--good:#34d399;--bad:#f87171;--hl:#0f2a22}}
*{box-sizing:border-box}body{margin:0;font:15px/1.45 -apple-system,'Apple SD Gothic Neo','Malgun Gothic',system-ui,sans-serif;background:var(--bg);color:var(--ink);-webkit-text-size-adjust:100%}
main{max-width:560px;margin:auto;padding:12px 12px 24px}
h1{font-size:19px;margin:6px 2px 10px}
.sum{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:6px}
.sb{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:9px 8px;text-align:center}
.sb .k{font-size:12px;color:var(--mut)}.sb .v{font-size:17px;font-weight:800;margin-top:2px}.sb .s{font-size:12px;margin-top:1px}
.day{display:flex;justify-content:space-between;align-items:baseline;margin:18px 2px 8px}
.day b{font-size:16px}.day span{font-size:12px;color:var(--mut)}
.pk{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:11px 12px;margin-bottom:9px;border-left:5px solid var(--c)}
.top{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--mut)}
.tag{color:#fff;background:var(--c);border-radius:6px;padding:1px 7px;font-weight:700;font-size:12px;white-space:nowrap}
.top .meta{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.res{font-weight:800;font-size:13px;white-space:nowrap}.res.w{color:var(--good)}.res.l{color:var(--bad)}.res.p{color:var(--mut);font-weight:600}
.vs{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:8px;margin:9px 0 7px}
.tm{font-size:16px;font-weight:700;word-break:keep-all;line-height:1.25;padding:6px 4px;border-radius:9px;text-align:center}
.tm.on{background:var(--hl);outline:2px solid var(--c)}
.sc{text-align:center;min-width:64px}.sc .big{font-size:20px;font-weight:800;letter-spacing:.5px}.sc small{display:block;font-size:11px;color:var(--mut)}
.bot{display:flex;flex-wrap:wrap;gap:4px 10px;font-size:13px;color:var(--mut);border-top:1px dashed var(--line);padding-top:7px}
.bot b{color:var(--ink)}
.note{font-size:12px;color:var(--mut);margin:4px 2px}

.cbh{display:flex;gap:10px;margin:10px 0 6px}.cbh div{flex:1;background:var(--bg);border-radius:10px;padding:7px 10px}.cbh small{display:block;font-size:11px;color:var(--mut)}.cbh b{font-size:19px}
.leg{display:flex;align-items:center;gap:8px;padding:7px 0;border-top:1px dashed var(--line)}.lt{font-size:13px;width:34px;text-align:center}.lm{flex:1;min-width:0;font-size:14px;line-height:1.35;word-break:keep-all}.lm .mut{font-size:12px}.lo{font-weight:800;font-size:14px}
.rr table{width:100%;border-collapse:collapse;font-size:12.5px;margin-top:8px;font-variant-numeric:tabular-nums}.rr th{color:var(--mut);font-weight:500;font-size:11px}.rr td,.rr th{padding:6px 3px;text-align:right;border-bottom:1px solid var(--line);white-space:nowrap}.rr td:first-child{text-align:left;font-weight:700}.rr tr.tot td{border-bottom:0;background:var(--bg)}
.sec{margin:14px 0 22px}.sec h2{font-size:17px;margin:0 2px 8px;color:var(--c)}
.rrbox{display:flex;gap:12px;align-items:center;background:var(--card);border:1px solid var(--line);border-top:4px solid var(--c);border-radius:14px;padding:12px 14px;margin-bottom:10px}
.big2{font-size:30px;font-weight:900;text-align:center;min-width:96px;line-height:1.1}.big2 small{display:block;font-size:11px;color:var(--mut);font-weight:600}
.kv{flex:1;display:grid;grid-template-columns:auto 1fr;gap:3px 10px;font-size:13px}.kv span{color:var(--mut)}.kv b{text-align:right;font-variant-numeric:tabular-nums}
.cday{font-size:12px;color:var(--mut);font-weight:700;margin:10px 4px 5px}
.morebtn{display:block;text-align:center;margin:14px 0 4px;padding:12px;border-radius:12px;background:var(--card);border:1px solid var(--line);color:var(--ink);font-weight:700;text-decoration:none}.morebtn.sub{background:none;border:0;color:var(--mut);font-size:13px;font-weight:500}
.grp{font-size:13px;font-weight:800;color:var(--c);margin:12px 4px 6px;display:flex;align-items:center;gap:6px}.grp:before{content:'';width:4px;height:14px;border-radius:2px;background:var(--c)}.grp span{color:var(--mut);font-weight:500;font-size:12px}
</style></head><body><?= topnav($p) ?><main>
<h1><?= $p === 'combo' ? '🎯 조합 · 환수율' : '⭐ 전체 추천' ?></h1>
<?php if ($p === 'combo') {
    $comboCard = function ($c) use ($e, $short) {
                $color = ['low' => '#16a34a', 'mid' => '#ea580c'][$c['kind']] ?? '#db2777';
                $res = $c['win'] === null ? '<span class="res p">대기</span>' : '<span class="res ' . ($c['win'] ? 'w">✓ 적중' : 'l">✗ 실패') . '</span>';
                echo '<div class="pk cb" style="--c:' . $color . '"><div class="top"><span class="tag">' . $e($c['label']) . ' 조합</span>' . (!empty($c['test']) ? '<span class="tag" style="background:#6b7280">🧪 테스트</span>' : '') . '<span class="meta">' . count($c['legs']) . '경기</span>' . $res . '</div>';
                // 베트맨 예상 배당: 베트맨에서 읽어 온 실제 배당이 있으면 그것, 없으면 해외 배당 × (해외 수수료 ÷ 베트맨 수수료) — 축구 0.925, NBA 0.93
                $bo = 1; $real = 0;
                foreach ($c['legs'] as $l) { if (!empty($l['bodd'])) { $bo *= $l['bodd']; $real++; } else $bo *= $l['odd'] * (str_contains($l['tag'], '🏀') ? 0.93 : 0.925); }
                $bnote = $real === count($c['legs']) ? '실제 베트맨 배당' : ($real ? '일부 실제 · 나머지 추정' : '추정 · 해외 배당에서 수수료 차이만큼 깎음');
                echo '<div class="cbh"><div><small>전체 배당</small><b>' . number_format($c['odd'], 2) . '배</b></div><div><small>🎰 베트맨 예상</small><b style="color:#b91c1c">' . number_format($bo, 2) . '배</b></div><div><small>모두 맞을 확률</small><b>' . round($c['prob'] * 100, 1) . '%</b></div></div><div class="mut" style="font-size:11px;margin:-2px 0 6px;text-align:right">🎰 ' . $bnote . '</div>';
                foreach ($c['legs'] as $l) {
                    $st = $l['win'] === null ? '<span class="mut">대기</span>' : ($l['win'] ? '<span class="res w">✓</span>' : '<span class="res l">✗</span>');
                    $src = str_contains($l['tag'], '🏀') ? 'nba' : 'soccer';
                    echo '<div class="leg"><span class="lt">' . $e($l['tag']) . '</span><div class="lm"><b>' . $e($short(str_replace(' 승', '', $l['pick']), $src)) . ($l['pick'] === '무승부' ? '' : ' 승') . '</b> <span class="mut">' . $e($short($l['home'], $src) . ' vs ' . $short($l['away'], $src)) . '</span><br><span class="mut">' . $e($l['when']) . ($l['score'] ? ' · ' . $e($l['score']) : '') . '</span></div><span class="lo">' . number_format($l['odd'], 2) . (!empty($l['bodd']) ? '<br><small style="color:#b91c1c;font-weight:600">🎰' . number_format($l['bodd'], 2) . (!empty($l['bno']) ? ' · ' . $e($l['bno']) . '번' : '') . '</small>' : '') . '</span>' . $st . '</div>';
                }
                echo '</div>';
    };
    $STAKE = 100000; $won = fn($x) => number_format(round($x)) . '원';
    $showAll = isset($_GET['all']);
    $allC = array_merge([], ...array_values($combos));
    echo '<div class="note">아침(☀️ 오전 NBA·J1)과 저녁(🌙 유럽 축구·새벽 NBA)에 각각 <b>🎯 5배 이하</b>·<b>⚡ 5~10배 조합</b>(⭐ 일반 + 💰)과 <b>🚀 10배 이상 조합</b>(⭐ 일반 + 🔥 역배)을 1개씩 만들어요. 그 배당을 만들 경기가 없으면 쉬어요. 대부분 틀리고 가끔 크게 맞는 구조라 적은 금액으로만 보세요. 각각 <b>10만원씩</b> 샀다고 가정한 환수율이에요. 환수율 100% 이상이면 이익.</div>';
    foreach (['low' => ['🎯 5배 이하 조합', '#16a34a'], 'mid' => ['⚡ 5~10배 조합', '#ea580c'], 'high' => ['🚀 10배 이상 조합', '#db2777']] as $k => [$label, $color]) {   // 12/23부터 10배 이상만 (베트맨 수수료 반영 검증에서 유일하게 플러스). 예전 5배·5~10배 기록은 DB에 남아 있음
        $list = array_values(array_filter($allC, fn($c) => $c['kind'] === $k));
        usort($list, fn($a, $b) => strcmp($b['slate'], $a['slate']));
        $f = array_filter($list, fn($c) => $c['win'] !== null && empty($c['test']));
        $n = count($f); $w = count(array_filter($f, fn($c) => $c['win']));
        $in = $n * $STAKE; $out = array_sum(array_map(fn($c) => $c['win'] ? (float)$c['odd'] * $STAKE : 0, $f));
        $rate = $in ? $out / $in * 100 : null; $net = $out - $in; $wait = count(array_filter($list, fn($c) => $c['win'] === null && empty($c['test'])));
        echo '<div class="sec" style="--c:' . $color . '"><h2>' . $label . '</h2>';
        echo '<div class="rrbox"><div class="big2" style="color:var(--' . ($rate === null ? 'mut' : ($rate >= 100 ? 'good' : 'bad')) . ')">' . ($rate === null ? '-' : round($rate, 1) . '%') . '<small>환수율</small></div>' .
            '<div class="kv"><span>구매</span><b>' . $n . '회</b><span>적중</span><b>' . $w . '회' . ($n ? ' (' . round($w / $n * 100) . '%)' : '') . '</b><span>투자</span><b>' . $won($in) . '</b><span>환수</span><b>' . $won($out) . '</b>' .
            '<span>순손익</span><b style="color:var(--' . ($net >= 0 ? 'good' : 'bad') . ')">' . ($net > 0 ? '+' : '') . $won($net) . '</b>' . ($wait ? '<span>대기</span><b>' . $wait . '개</b>' : '') . '</div></div>';
        $sp = [];
        foreach (['am' => '☀️ 오전', 'pm' => '🌙 오후'] as $sk => $sl) { // 오전·오후 나눠 보기
            $g = array_filter($f, fn($c) => ($c['ses'] ?? '') === $sk); $gn = count($g);
            if (!$gn) { $sp[] = '<b>' . $sl . '</b> 기록 없음'; continue; }
            $gw = count(array_filter($g, fn($c) => $c['win'])); $go = array_sum(array_map(fn($c) => $c['win'] ? (float)$c['odd'] * $STAKE : 0, $g)); $gr = $go / ($gn * $STAKE) * 100;
            $sp[] = '<b>' . $sl . '</b> ' . $gn . '회 중 ' . $gw . '적중 · 환수율 <b style="color:var(--' . ($gr >= 100 ? 'good' : 'bad') . ')">' . round($gr, 1) . '%</b> (' . ($go - $gn * $STAKE >= 0 ? '+' : '') . $won($go - $gn * $STAKE) . ')';
        }
        echo '<div class="note" style="margin-top:6px">' . implode(' &nbsp;|&nbsp; ', $sp) . '</div>';
        $nowK = new DateTime('now', new DateTimeZone('Asia/Seoul'));
        $curSlate = $nowK->format('Y-m-d'); $prevSlate = (clone $nowK)->modify('-1 day')->format('Y-m-d');
        $keep = fn($c) => $c['slate'] === $curSlate || ($c['slate'] === $prevSlate && (int)$nowK->format('G') < 9 && ($c['ses'] ?? '') === 'pm'); // 오늘 조합 + 아침 9시 전엔 어젯밤 조합
        $shown = $showAll ? $list : array_values(array_filter($list, $keep)); // 하루 지나면 숨김 (지난 조합 보기에서 확인)
        usort($shown, fn($a, $b) => strcmp($b['slate'], $a['slate']) ?: strcmp($b['ses'] ?? '', $a['ses'] ?? '')); // 같은 날은 저녁 → 아침 순
        foreach ($shown as $c) { echo '<div class="cday">' . $e(substr($c['slate'], 5)) . ' 구매분' . (isset($c['ses']) ? ($c['ses'] === 'am' ? ' · ☀️ 아침' : ' · 🌙 저녁') : '') . '</div>'; $comboCard($c); }
        if (!$shown) echo '<div class="pk">' . ($list ? '오늘은 아직 조합이 없습니다.' : '아직 조합이 없습니다.') . '</div>';
        echo '</div>';
    }
    $more = count(array_filter(array_keys($combos), fn($d) => $d !== ($curSlate ?? '')));
    echo $showAll ? '<a class="morebtn" href="?p=combo">← 오늘 것만 보기</a>' : ($more ? '<a class="morebtn" href="?p=combo&all=1">📅 지난 조합 보기 (' . $more . '일 더)</a>' : '<a class="morebtn sub" href="?p=combo&all=1">📅 지난 조합 보기</a>');
    echo '<div style="text-align:center;padding:16px"><a href="?logout" style="color:#9aa1ab;font-size:12px">🔒 로그아웃</a></div></main></body></html>';
    exit;
} ?>
<div class="sum">
<?php
    $box = function ($label, $s, $color = null) use ($sg) {
        $rate = $s['f'] ? round($s['w'] / $s['f'] * 100) . '%' : '-';
        return '<div class="sb"' . ($color ? ' style="border-top:3px solid ' . $color . '"' : '') . '><div class="k">' . $label . '</div><div class="v">' . $rate .
            '</div><div class="s">' . $s['w'] . '/' . $s['f'] . ' · <span style="color:var(--' . ($s['pr'] >= 0 ? 'good' : 'bad') . ')">' . $sg($s['pr']) . '</span></div></div>';
    };
    echo $box('전체', $tot);
    foreach ($CAT as $k => [$label, $color]) echo $box($label, $stat(array_values(array_filter($items, fn($x) => $x['cat'] === $k))), $color);
?>
</div>
<div class="note">적중률 · 적중/결과 · 손익(1단위씩 걸었을 때). 결과는 경기 후 6시간 안에 채워져요.</div>
<?php
    $bySlate = [];
    foreach ($items as $it) $bySlate[$it['slate']][] = $it;
    if (!$bySlate) echo '<div class="pk">아직 추천이 없습니다.</div>';
    // 기본: 최근 2일만 · ?p=picks&all=1 → 지난 기록 전부
    $showAll = isset($_GET['all']);
    $slates = array_keys($bySlate); rsort($slates);
    $hidden = $showAll ? 0 : max(0, count($slates) - 2);
    $keep = $showAll ? $slates : array_slice($slates, 0, 2);
    if ($showAll) echo '<div class="day"><b>📅 지난 기록 전체</b><span><a href="./" style="color:var(--mut)">← 최근 2일만 보기</a></span></div>';
    foreach ($keep as $slate) { $list = $bySlate[$slate] ?? [];
        $s = $stat($list);
        echo '<div class="day"><b>' . $e(substr($slate, 5)) . ' 구매분</b><span>' .
            ($s['f'] ? $s['w'] . '/' . $s['f'] . ' 적중 · ' . $sg($s['pr']) : $e(substr($slate, 5)) . ' 09:00 ~ 다음날 08:59') . '</span></div>';
        $order = array_flip(array_keys($CAT));
        usort($list, fn($a, $b) => ($order[$a['cat']] <=> $order[$b['cat']]) ?: strcmp($a['when'], $b['when']));
        $prevCat = null;
        foreach ($list as $it) {
            [$label, $color] = $CAT[$it['cat']];
            if ($it['cat'] !== $prevCat) {
                $cnt = count(array_filter($list, fn($x) => $x['cat'] === $it['cat']));
                echo '<div class="grp" style="--c:' . $color . '">' . $label . ' <span>' . $cnt . '경기</span></div>';
                $prevCat = $it['cat'];
            }
            $done = $it['win'] !== null;
            $res = $done ? '<span class="res ' . ($it['win'] ? 'w">✓ 적중' : 'l">✗ 실패') . '</span>' : '<span class="res p">대기</span>';
            $sum = function ($sc) { return preg_match('/^(\d+)\s*[:\-]\s*(\d+)$/', trim((string)$sc), $m) ? (int)$m[1] + (int)$m[2] : null; }; // 합계 점수
            $ts = $sum($it['score'] ?? ''); $tp = $sum($it['pred'] ?? '');
            $center = $done ? '<div class="big">' . $e($it['score']) . '</div><small>예상 ' . $e($it['pred'] ?: '-') . '</small>' . ($ts !== null ? '<small style="display:block">합계 <b>' . $ts . '</b>' . ($tp !== null ? ' (예상 ' . $tp . ')' : '') . '</small>' : '')
                            : '<div class="big">' . $e($it['pred'] ?: 'vs') . '</div><small>예상 점수</small>' . ($tp !== null ? '<small style="display:block">예상 합계 <b>' . $tp . '</b></small>' : '');
            echo '<div class="pk" style="--c:' . $color . '"><div class="top"><span class="tag">' . $label . '</span>' . ($it['test'] ? '<span class="tag" style="background:#6b7280">🧪 테스트</span>' : '') . '<span class="meta">' .
                $e($it['league']) . ' · ' . $e($it['when']) . '</span>' . $res . '</div>' .
                '<div class="vs"><div class="tm' . ($it['pickSide'] === 'H' ? ' on' : '') . '">' . $e($it['home']) . '</div><div class="sc">' . $center .
                '</div><div class="tm' . ($it['pickSide'] === 'A' ? ' on' : '') . '">' . $e($it['away']) . '</div></div>' .
                '<div class="bot"><span>추천 <b>' . $e($it['pick']) . '</b></span><span>모델 ' . $pct($it['model']) . '</span><span>배당 <b>' .
                number_format($it['odd'], 2) . '</b></span></div></div>';
        }
    }
    if ($hidden) echo '<a href="?p=picks&all=1" style="display:block;text-align:center;margin:14px 0 4px;padding:12px;border-radius:12px;background:var(--card);border:1px solid var(--line);color:var(--ink);font-weight:700;text-decoration:none">📅 지난 기록 보기 (' . $hidden . '일 더)</a>';
    elseif (!$showAll && count($slates) > 0) echo '<a href="?p=picks&all=1" style="display:block;text-align:center;margin:14px 0 4px;color:var(--mut);font-size:13px">📅 지난 기록 보기</a>';
    if ($p === 'picks') echo '<a href="?p=bt" style="display:block;text-align:center;margin:10px 0 4px;padding:12px;border-radius:12px;background:var(--card);border:1px solid var(--line);color:var(--ink);font-weight:700;text-decoration:none">📊 과거 4개월 검증 보기</a>';
    echo '<div style="text-align:center;padding:16px"><a href="?logout" style="color:#9aa1ab;font-size:12px">🔒 로그아웃</a></div></main></body></html>';
    exit;
}
if (!isset($files[$p])) $p = 'soccer';
$html = file_get_contents(__DIR__ . '/tpl/' . $files[$p]);

if ($p === 'soccer') {
    $all = snap($db, 'soccer_all');
    $td = snap($db, 'soccer_today');
    if ($td) $td['hist'] = picks($db, 'soccer');
    $html = str_replace(['__ALL__', '__TD__'], [$J($all), $J($td)], $html);
} else {
    $d = snap($db, $p);
    if ($d) $d['hist'] = picks($db, $p);
    $html = str_replace('__D__', $J($d), $html);
}
// 페이지 사이 링크 + 로그아웃
$html = str_replace(['href="index.html"', 'href="nba.html"', 'href="draw.html"'], ['href="?p=soccer"', 'href="?p=nba"', 'href="?p=draw"'], $html);
// 추천은 '전체 추천' 페이지에 모았으니 상세 페이지에서는 뺌 → 첫 탭을 '다음 경기'로
$html = preg_replace('#<button[^>]*data-t="pk"[^>]*>.*?</button>#u', '', $html, 1);
$html = preg_replace('#<section id="pk" class="on">#', '<section id="pk">', $html, 1);
$html = str_replace(['<button data-t="up">', '<section id="up">'], ['<button class="on" data-t="up">', '<section id="up" class="on">'], $html);
// 휴대폰 화면용
$MOBILE = <<<'CSS'
<style>
#picks,#upsets{display:none!important}
header .sub:has(a){display:none}
nav{scrollbar-width:none}nav::-webkit-scrollbar{display:none}
@media(max-width:760px){
header{padding:14px 14px 2px}h1{font-size:19px}.sub{font-size:12px}
nav{padding:0 12px!important;overflow-x:auto;flex-wrap:nowrap!important;gap:6px}
nav button{white-space:nowrap;flex:none;padding:7px 12px!important;font-size:13.5px}
#tabs{position:sticky;top:0;z-index:5;background:var(--bg);padding-top:8px!important;padding-bottom:8px!important;margin-top:4px}
main{padding:6px 12px 24px!important}
.grid{grid-template-columns:1fr!important;gap:10px}
.card{padding:12px!important;overflow-x:auto;border-radius:12px}
.kpis{grid-template-columns:repeat(3,1fr)!important;gap:8px!important;margin-bottom:10px}
.kpis .card{margin:0!important;padding:10px!important}.kpi .v{font-size:16px!important;word-break:keep-all}.kpi .k{font-size:11px!important}
table{font-size:12.5px}th,td{padding:6px 4px!important;white-space:nowrap}
.teams{font-size:14.5px}
#rsList table,#rsList tbody{display:block;width:100%}
#rsList tr{display:grid;grid-template-columns:38px 1fr 66px 1fr;align-items:center;border-bottom:1px solid var(--line);padding:6px 0}
#rsList tr:last-child{border-bottom:0}
#rsList td{border:0!important;width:auto!important;padding:1px 2px!important;white-space:normal;word-break:keep-all;font-size:13px}
#rsList td:nth-child(2){text-align:right!important}
#rsList td:nth-child(3){text-align:center!important;white-space:nowrap}
#upT th:nth-child(2),#upT td:nth-child(2),#upT th:nth-child(4),#upT td:nth-child(4),#upT th:nth-child(6),#upT td:nth-child(6),#upT th:nth-child(7),#upT td:nth-child(7),#upT th:nth-child(8),#upT td:nth-child(8){display:none}
#upT td:nth-child(3){white-space:normal;word-break:keep-all}
#rsList td:nth-child(4){text-align:left!important}
#rsList td:nth-child(n+5){grid-column:2/5;text-align:center!important;font-size:11.5px}
svg{height:180px}
}
</style>
CSS;
$html = str_replace('</head>', $MOBILE . PWA . '</head>', $html);
// 긴 팀 이름 줄이기
$map = $SHORT;
if ($p === 'nba' && !empty($d['standings'])) foreach ($d['standings'] as $t) {   // NBA: 도시 이름만 (LA 두 팀은 닉네임)
    $n = $t['team'] ?? ''; if ($n === '' || isset($map[$n])) continue;
    $parts = explode(' ', $n);
    $map[$n] = bm($n, 'nba');
}
$html = strtr($html, $map);
$html = preg_replace('/<body>/', '<body>' . topnav($p), $html, 1);
$html = str_replace('</body>', '<div style="text-align:center;padding:16px"><a href="?logout" style="color:#9aa1ab;font-size:12px">🔒 로그아웃</a></div></body>', $html);
echo $html;
