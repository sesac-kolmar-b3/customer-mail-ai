// [제외 기록] 1차 정제에서 걸러진 메일(빈 메일·중복 메일)을 결과에 '제외'로 남긴다. AI 분석·알림 대상 아님.
// 모드: Run Once for All Items
return $input.all().map((it) => {
  const { attachments, ...m } = it.json;
  return { json: { ...m, attachments: (attachments || []).map(({ base64, headHex, ...r }) => r), excluded: true } };
});
