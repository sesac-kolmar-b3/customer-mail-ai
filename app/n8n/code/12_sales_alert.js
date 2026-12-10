// [영업 알림 결과 기록] 영업 자동 알림(SMTP) 결과를 salesAlert에 남긴다. 실제로 보낸 건만 delivered·deliveredAt이 찬다.
//  - 테스트 세트 실행(source가 imap이 아님)이나 SMTP 미설정이면 '영업 알림 발송 가능?'의 false 쪽에서 메일이 그대로 들어온다 → 미발송(사유) 기록
//  - 발송 쪽이면 들어온 항목은 SMTP 결과(messageId·accepted 또는 error)이고, 메일 본문은 '담당자 알림 생성'에서 같은 순서로 다시 읽는다
//  - 노랑·빨강의 notification은 영업 담당자 검토 요청이라 같은 발송 결과를 함께 적는다
//  - 결과 파일이 커지지 않게 알림 html은 저장하지 않는다 (본문은 notification.html과 같은 구성)
// 모드: Run Once for All Items
const src = $('담당자 알림 생성').all();
const inp = $input.all();
const sentBranch = inp.length > 0 && !inp[0].json.salesAlert;
const now = new Date().toISOString();

return src.map(({ json: m }, i) => {
  const r = sentBranch ? (inp[i] && inp[i].json) || { error: 'SMTP 결과 없음' } : null;
  const ok = !!(r && !r.error && (r.messageId || (r.accepted || []).length));
  const why = !r ? (m.source === 'imap' ? 'SMTP 미설정' : '테스트 실행 — 알림 생략') : ok ? '' : `발송 실패: ${String(r.error || '응답 없음').slice(0, 200)}`;
  const { html, ...alert } = m.salesAlert || {};
  const salesAlert = {
    ...alert, delivered: ok, deliveredAt: ok ? now : null, messageId: ok ? r.messageId || '' : '',
    delivery: ok ? `영업 자동 알림 — n8n SMTP 실제 발송 (${(r.accepted || []).join(', ')})` : `영업 자동 알림 — 미발송(${why})`,
    notSentReason: ok ? '' : why,
    // 실제 메일함 수신이면 메일 Date 헤더부터 알림 발송까지 걸린 시간(초). 수신일시가 분 단위라 최대 59초 크게 나온다
    ...(ok && m.source === 'imap' && m.receivedEpoch ? { latencySec: Math.round((Date.parse(now) - m.receivedEpoch) / 1000) } : {}),
  };
  const notification = m.review && m.review.type === '고객 회신'
    ? { ...m.notification, delivered: ok, deliveredAt: salesAlert.deliveredAt, notSentReason: salesAlert.notSentReason, delivery: `영업 담당자 검토 요청 — ${salesAlert.delivery}` }
    : m.notification;
  return { json: { ...m, salesAlert, notification } };
});
