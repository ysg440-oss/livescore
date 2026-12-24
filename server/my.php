<?php
// ---------- 📝 내 추천 (index.php 에서 include, 로그인된 상태) ----------
// 🎰 베트맨 화면에서 칸을 눌러 담은 픽(단일·조합)을 저장하고, 축구·NBA는 lv_matches 점수로 자동 채점.
// 다른 종목(KBL 등)은 직접 적중/실패 표시.
$db->exec("CREATE TABLE IF NOT EXISTS lv_mypicks (
    id INT AUTO_INCREMENT PRIMARY KEY, created DATETIME NOT NULL, kind VARCHAR(8) NOT NULL,
    legs TEXT NOT NULL, odd DECIMAL(9,3) NOT NULL, stake INT NOT NULL DEFAULT 10000, win TINYINT NULL, memo VARCHAR(200) NOT NULL DEFAULT ''
) DEFAULT CHARSET=utf8mb4");

$a = $_GET['a'] ?? '';
if ($a !== '' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    header('Content-Type: application/json; charset=utf-8');
    $in = json_decode(file_get_contents('php://input'), true) ?: [];
    $s = fn($v, $n = 64) => mb_substr(trim(strip_tags((string)$v)), 0, $n);
    if ($a === 'add') {
        $legs = [];
        foreach (array_slice($in['legs'] ?? [], 0, 10) as $l) {
            $odd = (float)($l['odd'] ?? 0);
            if ($odd < 1.01 || $odd > 1000) continue;
            $legs[] = ['round' => $s($l['round'] ?? '', 8), 'no' => $s($l['no'] ?? '', 6), 'sport' => $s($l['sport'] ?? '', 8), 'league' => $s($l['league'] ?? '', 24),
                'date' => $s($l['date'] ?? '', 10), 'time' => $s($l['time'] ?? '', 5), 'home' => $s($l['home'] ?? ''), 'away' => $s($l['away'] ?? ''),
                'type' => $s($l['type'] ?? '', 16), 'line' => $s($l['line'] ?? '', 10), 'pick' => $s($l['pick'] ?? '', 8), 'odd' => $odd, 'win' => null, 'score' => null];
        }
        if (!$legs) { echo '{"ok":false,"err":"선택 없음"}'; exit; }
        $stake = max(1000, min(10000000, (int)($in['stake'] ?? 10000)));
        $mode = ($in['mode'] ?? '') === 'combo' && count($legs) > 1 ? 'combo' : 'single';
        $st = $db->prepare("INSERT INTO lv_mypicks (created, kind, legs, odd, stake) VALUES (?, ?, ?, ?, ?)");
        $now = date('Y-m-d H:i:s');
        if ($mode === 'combo') {
            $odd = array_reduce($legs, fn($c, $l) => $c * $l['odd'], 1);
            $st->execute([$now, 'combo', json_encode($legs, JSON_UNESCAPED_UNICODE), round($odd, 3), $stake]);
        } else foreach ($legs as $l) $st->execute([$now, 'single', json_encode([$l], JSON_UNESCAPED_UNICODE), $l['odd'], $stake]);
        echo json_encode(['ok' => true, 'n' => $mode === 'combo' ? 1 : count($legs)]);
        exit;
    }
    $id = (int)($in['id'] ?? 0);
    if ($a === 'del') { $db->prepare("DELETE FROM lv_mypicks WHERE id = ?")->execute([$id]); echo '{"ok":true}'; exit; }
    if ($a === 'mark') {   // 직접 채점: leg 번호, v = 1(적중) 0(실패) null(취소)
        $r = $db->prepare("SELECT legs FROM lv_mypicks WHERE id = ?"); $r->execute([$id]);
        $legs = json_decode((string)$r->fetchColumn(), true) ?: [];
        $k = (int)($in['leg'] ?? 0);
        if (isset($legs[$k])) { $legs[$k]['win'] = $in['v'] === null ? null : (bool)$in['v']; $legs[$k]['manual'] = $in['v'] !== null; }
        $db->prepare("UPDATE lv_mypicks SET legs = ? WHERE id = ?")->execute([json_encode($legs, JSON_UNESCAPED_UNICODE), $id]);
        echo '{"ok":true}'; exit;
    }
    echo '{"ok":false}'; exit;
}

// ---------- 자동 채점 ----------
$norm = fn($t) => preg_replace('/FC|F\.|\.|\s/u', '', (string)$t);
$same = function ($a, $b) use ($norm) { $x = $norm($a); $y = $norm($b); return $x !== '' && $y !== '' && ($x === $y || mb_strpos($x, $y) !== false || mb_strpos($y, $x) !== false); };
$findScore = function ($l) use ($db, $same) {
    $sport = $l['sport'] === '축구' ? 'soccer' : ($l['league'] === 'NBA' ? 'nba' : null);
    if (!$sport || !$l['date']) return null;
    $st = $db->prepare("SELECT kdate, home, away, hs, as_ FROM lv_matches WHERE sport = ? AND kdate LIKE ?");
    $d = $l['date'];
    foreach ([$d, date('Y-m-d', strtotime($d . ' -1 day')), date('Y-m-d', strtotime($d . ' +1 day'))] as $dd) {   // NBA 날짜 표기 차이 대비
        $st->execute([$sport, $dd . '%']);
        foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $m) if ($same($m['home'], $l['home']) && $same($m['away'], $l['away'])) return [(int)$m['hs'], (int)$m['as_']];
    }
    return null;
};
$grade = function ($l, $hs, $as) {
    $line = (float)preg_replace('/[^\d.+-]/', '', $l['line'] ?: '0');
    $p = $l['pick']; $t = $l['type'];
    if (mb_strpos($t, '언더') !== false) { $tot = $hs + $as; if ($tot == $line) return null; return mb_strpos($p, '오버') !== false ? $tot > $line : $tot < $line; }
    if (preg_match('/SUM|홀|짝/u', $t) || preg_match('/홀|짝/u', $p)) return (($hs + $as) % 2 === 1) === (mb_strpos($p, '홀') !== false);
    if (mb_strpos($t, '승5패') !== false) { $d = $hs - $as; $res = abs($d) <= 5 ? '5' : ($d > 0 ? '승' : '패'); return mb_substr($p, 0, 1) === $res; }
    $d = $hs - $as + (mb_strpos($t, '핸디') !== false ? $line : 0);
    $res = $d > 0 ? '승' : ($d < 0 ? '패' : '무');
    return mb_substr($p, 0, 1) === $res;
};
$rows = $db->query("SELECT * FROM lv_mypicks ORDER BY id DESC")->fetchAll(PDO::FETCH_ASSOC);
foreach ($rows as &$r) {
    $legs = json_decode($r['legs'], true) ?: [];
    $changed = false;
    foreach ($legs as &$l) {
        if ($l['win'] !== null && !empty($l['manual'])) continue;
        if ($l['win'] !== null) continue;
        $sc = $findScore($l);
        if ($sc) { $l['score'] = $sc[0] . ':' . $sc[1]; $l['win'] = $grade($l, $sc[0], $sc[1]); $changed = true; }
    }
    unset($l);
    $win = null;
    if (array_filter($legs, fn($l) => $l['win'] === false)) $win = 0;
    elseif (!array_filter($legs, fn($l) => $l['win'] === null)) $win = 1;
    if ($changed || ($win !== null && (string)$win !== (string)$r['win'])) {
        $db->prepare("UPDATE lv_mypicks SET legs = ?, win = ? WHERE id = ?")->execute([json_encode($legs, JSON_UNESCAPED_UNICODE), $win, $r['id']]);
    }
    $r['legsA'] = $legs; $r['win'] = $win;
}
unset($r);

// ---------- 화면 ----------
$e = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES);
$won = fn($x) => number_format((int)round($x)) . '원';
$stat = function ($list) use ($won) {
    $f = array_filter($list, fn($r) => $r['win'] !== null);
    $in = array_sum(array_map(fn($r) => $r['stake'], $f));
    $out = array_sum(array_map(fn($r) => $r['win'] ? $r['stake'] * $r['odd'] : 0, $f));
    $w = count(array_filter($f, fn($r) => $r['win']));
    return [count($list), count($f), $w, $in, $out];
};
$box = function ($title, $list) use ($stat, $won) {
    [$n, $f, $w, $in, $out] = $stat($list);
    $rate = $in ? $out / $in * 100 : null;
    return '<div class="sb"><div class="st">' . $title . '</div><div class="sv">' . ($rate === null ? '-' : number_format($rate, 0) . '%') . '<small>환수율</small></div>'
        . '<div class="sd">저장 ' . $n . ' · 결과 ' . $f . ' · 적중 ' . $w . '<br>투자 ' . $won($in) . ' → 환수 ' . $won($out) . '<br><b class="' . ($out - $in >= 0 ? 'pos' : 'neg') . '">' . ($out - $in >= 0 ? '+' : '') . $won($out - $in) . '</b></div></div>';
};
$singles = array_values(array_filter($rows, fn($r) => $r['kind'] === 'single'));
$combos = array_values(array_filter($rows, fn($r) => $r['kind'] === 'combo'));
$legHtml = function ($r, $k, $l) use ($e) {
    $st = $l['win'] === null ? '<span class="rs p">대기</span>' : ($l['win'] ? '<span class="rs w">✓</span>' : '<span class="rs l">✗</span>');
    $auto = ($l['sport'] === '축구' || $l['league'] === 'NBA');
    $btn = (!$auto || !empty($l['manual'])) ? '<span class="mk"><button onclick="mk(' . $r['id'] . ',' . $k . ',1)">적중</button><button onclick="mk(' . $r['id'] . ',' . $k . ',0)">실패</button>' . ($l['win'] !== null ? '<button onclick="mk(' . $r['id'] . ',' . $k . ',null)">취소</button>' : '') . '</span>' : '';
    $type = (mb_strpos($l['type'], '핸디') !== false ? '핸디캡 ' . $l['line'] : (mb_strpos($l['type'], '언더') !== false ? '언더오버 ' . $l['line'] : $l['type']));
    return '<div class="lg"><div class="l1"><span class="no">' . $e($l['no']) . '</span> ' . $e($l['home']) . ' <i>vs</i> ' . $e($l['away']) . $st . '</div>'
        . '<div class="l2">' . ($l['sport'] === '축구' ? '⚽' : '🏀') . ' ' . $e($l['league']) . ' · ' . $e(substr($l['date'], 5)) . ' ' . $e($l['time']) . ' · ' . $e($type)
        . ' → <b>' . $e($l['pick']) . '</b> @' . number_format($l['odd'], 2) . ($l['score'] ? ' · 결과 ' . $e($l['score']) : '') . '</div>' . $btn . '</div>';
};
$card = function ($r) use ($legHtml, $won) {
    $res = $r['win'] === null ? '<span class="rs p">대기</span>' : ($r['win'] ? '<span class="rs w">✓ 적중</span>' : '<span class="rs l">✗ 실패</span>');
    $h = '<div class="pc ' . ($r['win'] === null ? '' : ($r['win'] ? 'cw' : 'cl')) . '"><div class="ph">' . ($r['kind'] === 'combo' ? '🎯 내 조합 ' . count($r['legsA']) . '경기' : '📝 단일') . ' · <b>' . number_format($r['odd'], 2) . '배</b> · ' . $won($r['stake']) . $res
        . '<button class="del" onclick="del(' . $r['id'] . ')">삭제</button></div>';
    foreach ($r['legsA'] as $k => $l) $h .= $legHtml($r, $k, $l);
    return $h . '<div class="pf">' . substr($r['created'], 5, 11) . ' 저장' . ($r['win'] ? ' · 환수 ' . $won($r['stake'] * $r['odd']) : '') . '</div></div>';
};
?><!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>📝 내 추천</title><?= PWA ?>
<style>body{margin:0;background:#f3f4f6;font:14px -apple-system,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;color:#111827}.w0{max-width:760px;margin:auto;padding:14px}h1{font-size:20px;margin:6px 0 8px}
.note{background:#eff6ff;border:1px solid #bfdbfe;border-radius:12px;padding:10px 12px;font-size:12.5px;color:#1e40af;line-height:1.55}
.sbs{display:flex;gap:8px;margin:12px 0}.sb{flex:1;background:#fff;border-radius:14px;padding:10px;box-shadow:0 1px 3px #0001}.st{font-weight:700;font-size:13px}.sv{font-size:26px;font-weight:800;margin:4px 0}.sv small{font-size:11px;color:#6b7280;margin-left:4px;font-weight:400}.sd{font-size:11.5px;color:#4b5563;line-height:1.5}
.pc{background:#fff;border-radius:14px;padding:10px 12px;margin:10px 0;box-shadow:0 1px 3px #0001;border-left:4px solid #9ca3af}.pc.cw{border-left-color:#10b981}.pc.cl{border-left-color:#ef4444}
.ph{font-size:13px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}.del{margin-left:auto;border:0;background:#f3f4f6;color:#6b7280;border-radius:8px;padding:4px 8px;font-size:11.5px}
.lg{border-top:1px solid #f1f5f9;padding:7px 0;margin-top:6px}.l1{font-weight:700;font-size:14px;display:flex;align-items:center;gap:5px}.l1 i{font-style:normal;color:#9ca3af;font-weight:400;font-size:12px}.l2{font-size:12px;color:#4b5563;margin-top:2px}
.no{display:inline-block;min-width:20px;text-align:center;background:#b91c1c;color:#fff;border-radius:6px;font-weight:800;font-size:11px;padding:1px 4px}
.rs{margin-left:auto;font-weight:800;font-size:12.5px}.rs.w{color:#059669}.rs.l{color:#dc2626}.rs.p{color:#9ca3af}.ph .rs{margin-left:6px}
.mk{display:flex;gap:6px;margin-top:5px}.mk button{border:1px solid #e5e7eb;background:#fff;border-radius:8px;padding:4px 10px;font-size:12px}.pf{font-size:11px;color:#9ca3af;margin-top:4px}
.pos{color:#059669}.neg{color:#dc2626}h2{font-size:15px;margin:16px 0 4px}.go{display:block;text-align:center;margin:10px 0;padding:12px;border-radius:12px;background:#111827;color:#fff;font-weight:700;text-decoration:none}</style></head><body><div class="w0">
<h1>📝 내 추천</h1>
<div class="note">🎰 베트맨 화면에서 칸을 눌러 담은 픽이에요. 축구(우리 리그·컵)·NBA는 경기 끝나면 <b>자동 채점</b>, KBL·WKBL 등은 <b>적중/실패</b>를 직접 눌러 주세요.<br>축구는 90분 결과 기준이에요 (연장·승부차기 경기는 직접 확인).</div>
<a class="go" href="?p=betman">🎰 베트맨에서 픽 담기</a>
<div class="sbs"><?= $box('📝 단일', $singles) . $box('🎯 내 조합', $combos) ?></div>
<?php if (!$rows) echo '<div class="pc">아직 저장한 픽이 없어요. 🎰 베트맨 화면에서 칸을 눌러 담아 보세요.</div>';
if ($combos) { echo '<h2>🎯 내 조합</h2>'; foreach ($combos as $r) echo $card($r); }
if ($singles) { echo '<h2>📝 단일</h2>'; foreach ($singles as $r) echo $card($r); } ?>
<div style="height:10px"></div></div>
<script>const post=(a,b)=>fetch("?p=my&a="+a,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b)}).then(r=>r.json()).then(()=>location.reload());
function del(id){if(confirm("이 픽을 삭제할까요?"))post("del",{id})}function mk(id,leg,v){post("mark",{id,leg,v})}</script>
<?= topnav('my') ?></body></html><?php
exit;
