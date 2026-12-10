// [발송 첨부 변환] 발송 웹훅 body.attachments([{ name, mime, base64 }])를 메일 첨부용 바이너리(att0, att1 …)로 바꾼다.
// 보조 서버가 고객 원본 첨부를 실제 파일로 넘긴다 → 담당자가 메일 프로그램에서 로그인 없이 연다.
// 모드: Run Once for All Items
return $input.all().map((it) => {
  const atts = (it.json.body && it.json.body.attachments) || [];
  const binary = {};
  atts.forEach((a, i) => { binary[`att${i}`] = { data: a.base64, mimeType: a.mime || 'application/octet-stream', fileName: a.name || `attachment_${i + 1}` }; });
  const { attachments, ...body } = it.json.body || {};
  return { json: { ...it.json, body, attachNames: Object.keys(binary).join(',') }, binary };
});
