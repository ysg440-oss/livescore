<?php
// 데이터 받는 곳: 이 컴퓨터(publish.mjs)가 매일 POST로 보냄 → MySQL 저장
// 보안: X-Token 헤더가 API_TOKEN과 같아야 함
require __DIR__ . '/_config.php';
header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] !== 'POST' || !hash_equals(API_TOKEN, $_SERVER['HTTP_X_TOKEN'] ?? '')) {
    http_response_code(403);
    echo '{"ok":false}';
    exit;
}
try {
    $db = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS,
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);

    // 카페24는 한 번에 받는 크기가 작아서, gzip 데이터를 조각으로 받아 DB에 모았다가 다 오면 합침
    $db->exec("CREATE TABLE IF NOT EXISTS lv_chunks (
        upload_id CHAR(32) NOT NULL, idx INT NOT NULL, data LONGBLOB NOT NULL, created DATETIME NOT NULL,
        PRIMARY KEY (upload_id, idx)
    ) DEFAULT CHARSET=utf8mb4");
    $uid = $_SERVER['HTTP_X_UPLOAD_ID'] ?? '';
    $idx = (int)($_SERVER['HTTP_X_CHUNK'] ?? -1);
    $cnt = (int)($_SERVER['HTTP_X_CHUNKS'] ?? 0);
    if (!preg_match('/^[a-f0-9]{32}$/', $uid) || $idx < 0 || $cnt < 1 || $idx >= $cnt || $cnt > 500) {
        http_response_code(400);
        echo '{"ok":false,"err":"chunk header"}';
        exit;
    }
    $db->exec("DELETE FROM lv_chunks WHERE created < NOW() - INTERVAL 1 DAY");
    $st = $db->prepare("REPLACE INTO lv_chunks (upload_id, idx, data, created) VALUES (?, ?, ?, NOW())");
    $st->bindValue(1, $uid);
    $st->bindValue(2, $idx, PDO::PARAM_INT);
    $st->bindValue(3, file_get_contents('php://input'), PDO::PARAM_LOB);
    $st->execute();
    $st = $db->prepare("SELECT COUNT(*) FROM lv_chunks WHERE upload_id = ?");
    $st->execute([$uid]);
    if ((int)$st->fetchColumn() < $cnt) {
        echo json_encode(['ok' => true, 'chunk' => $idx]);
        exit;
    }
    $st = $db->prepare("SELECT data FROM lv_chunks WHERE upload_id = ? ORDER BY idx");
    $st->execute([$uid]);
    $raw = implode('', $st->fetchAll(PDO::FETCH_COLUMN));
    $db->prepare("DELETE FROM lv_chunks WHERE upload_id = ?")->execute([$uid]);
    $in = json_decode((string)gzdecode($raw), true);
    if (!is_array($in)) {
        http_response_code(400);
        echo '{"ok":false,"err":"json"}';
        exit;
    }

    // 테이블 (없으면 만듦)
    $db->exec("CREATE TABLE IF NOT EXISTS lv_snapshots (
        name VARCHAR(32) PRIMARY KEY, body LONGTEXT NOT NULL, updated DATETIME NOT NULL
    ) DEFAULT CHARSET=utf8mb4");
    $db->exec("CREATE TABLE IF NOT EXISTS lv_picks (
        id INT AUTO_INCREMENT PRIMARY KEY,
        sport VARCHAR(10) NOT NULL, kind VARCHAR(10) NOT NULL, slate CHAR(10) NOT NULL,
        league VARCHAR(10) NOT NULL DEFAULT '', home VARCHAR(64) NOT NULL, away VARCHAR(64) NOT NULL,
        side VARCHAR(64) NOT NULL, odd DECIMAL(7,3) NULL, model DECIMAL(6,4) NULL, win TINYINT NULL,
        body TEXT NOT NULL, created DATETIME NOT NULL, updated DATETIME NOT NULL,
        UNIQUE KEY u (sport, kind, slate, home, away), KEY s (sport, slate)
    ) DEFAULT CHARSET=utf8mb4");
    $db->exec("CREATE TABLE IF NOT EXISTS lv_matches (
        id INT AUTO_INCREMENT PRIMARY KEY,
        sport VARCHAR(10) NOT NULL, league VARCHAR(10) NOT NULL, kdate VARCHAR(20) NOT NULL, ktime VARCHAR(8) NOT NULL DEFAULT '',
        home VARCHAR(64) NOT NULL, away VARCHAR(64) NOT NULL, hs INT NOT NULL, as_ INT NOT NULL, ftr CHAR(1) NOT NULL,
        pred TEXT NULL, updated DATETIME NOT NULL,
        UNIQUE KEY u (sport, league, kdate, home, away), KEY d (sport, kdate)
    ) DEFAULT CHARSET=utf8mb4");

    $now = date('Y-m-d H:i:s');
    $n = ['snapshots' => 0, 'picks' => 0, 'matches' => 0];
    $db->beginTransaction();

    $st = $db->prepare("INSERT INTO lv_snapshots (name, body, updated) VALUES (?, ?, ?)
        ON DUPLICATE KEY UPDATE body = VALUES(body), updated = VALUES(updated)");
    foreach (($in['snapshots'] ?? []) as $name => $body) {
        if (!preg_match('/^[a-z_]{1,32}$/', $name)) continue;
        $st->execute([$name, json_encode($body, JSON_UNESCAPED_UNICODE), $now]);
        $n['snapshots']++;
    }

    // 추천: 처음 저장된 내용은 유지하고, 결과(win·스코어)만 갱신
    $st = $db->prepare("INSERT INTO lv_picks (sport, kind, slate, league, home, away, side, odd, model, win, body, created, updated)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE body = IF(lv_picks.win IS NULL OR lv_picks.sport = 'combo' OR JSON_EXTRACT(lv_picks.body, '$.test') IS NOT NULL OR (IFNULL(JSON_TYPE(JSON_EXTRACT(lv_picks.body, '$.hg')), 'NULL') = 'NULL' AND IFNULL(JSON_TYPE(JSON_EXTRACT(lv_picks.body, '$.hs')), 'NULL') = 'NULL'), VALUES(body), lv_picks.body), win = VALUES(win), updated = VALUES(updated)");
    foreach (($in['picks'] ?? []) as $p) {
        $st->execute([$p['sport'], $p['kind'], $p['slate'], $p['league'] ?? '', $p['home'], $p['away'], $p['side'],
            $p['odd'], $p['model'], $p['win'] === null ? null : ($p['win'] ? 1 : 0),
            json_encode($p['body'], JSON_UNESCAPED_UNICODE), $now, $now]);
        $n['picks']++;
    }

    $st = $db->prepare("INSERT INTO lv_matches (sport, league, kdate, ktime, home, away, hs, as_, ftr, pred, updated)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE hs = VALUES(hs), as_ = VALUES(as_), ftr = VALUES(ftr), pred = VALUES(pred), updated = VALUES(updated)");
    // 교체된 추천 지우기 (사용자가 다시 추천을 요청한 경우만, data/pick_removals.json)
    $del = $db->prepare("DELETE FROM lv_picks WHERE sport = ? AND kind = ? AND slate = ? AND home = ? AND away = ?");
    $n['removed'] = 0;
    foreach (($in['remove'] ?? []) as $r) { $del->execute([$r['sport'], $r['kind'], $r['slate'], $r['home'], $r['away']]); $n['removed'] += $del->rowCount(); }
    foreach (($in['matches'] ?? []) as $m) {
        $st->execute([$m['sport'], $m['league'], $m['kdate'], $m['ktime'] ?? '', $m['home'], $m['away'], (int)$m['hs'], (int)$m['as'],
            $m['ftr'], isset($m['pred']) ? json_encode($m['pred'], JSON_UNESCAPED_UNICODE) : null, $now]);
        $n['matches']++;
    }
    $db->commit();

    $tot = [];
    foreach (['lv_snapshots', 'lv_picks', 'lv_matches'] as $t) $tot[$t] = (int)$db->query("SELECT COUNT(*) FROM $t")->fetchColumn();
    echo json_encode(['ok' => true, 'saved' => $n, 'total' => $tot], JSON_UNESCAPED_UNICODE);
} catch (Throwable $e) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    http_response_code(500);
    echo json_encode(['ok' => false, 'err' => get_class($e) . ': ' . $e->getMessage()], JSON_UNESCAPED_UNICODE);
}
