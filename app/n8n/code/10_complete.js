// [실행 완료 집계] 모든 메일 처리 후 1회 실행 — 신호등 분포를 대시보드에 알린다.
// 모드: Run Once for All Items
const items = $('담당자 알림 생성').all();
const count = { '초록': 0, '노랑': 0, '빨강': 0 };
for (const it of items) count[it.json.judgement.signal] = (count[it.json.judgement.signal] || 0) + 1;
return [{ json: { analyzed: items.length, signals: count, executionId: $execution.id, finishedAt: new Date().toISOString() } }];
