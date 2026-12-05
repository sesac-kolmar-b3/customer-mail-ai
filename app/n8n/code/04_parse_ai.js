// [AI 응답 파싱] OpenAI 응답(JSON) → analysis 객체. 원본 메일은 paired item으로 다시 연결한다.
// 모드: Run Once for All Items
return $input.all().map((it, i) => {
  const src = $('AI 요청 구성').itemMatching(i).json;
  const { openaiRequest, openaiUrl, ...mail } = src;
  let analysis = null;
  let analysisError = '';
  try {
    if (it.json.error) throw new Error(typeof it.json.error === 'string' ? it.json.error : JSON.stringify(it.json.error).slice(0, 300));
    const choice = it.json.choices && it.json.choices[0];
    if (!choice) throw new Error('응답에 choices 없음');
    if (choice.message.refusal) throw new Error('모델 거절: ' + choice.message.refusal);
    // 구조화 출력이 없는 게이트웨이(Codyssey)에서는 모델이 ```json 코드 블록으로 감싸기도 한다
    analysis = JSON.parse(String(choice.message.content).trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch (e) {
    analysisError = String(e.message || e);
  }
  if (analysis) {
    const s = Array.isArray(analysis.summary) ? analysis.summary.filter(Boolean) : [];
    while (s.length < 3) s.push('-');
    analysis.summary = s.slice(0, 3);
  }
  return {
    json: {
      ...mail,
      analysis,
      analysisMeta: {
        engine: 'OpenAI',
        model: openaiRequest.model,
        usage: it.json.usage || null,
        error: analysisError,
      },
    },
  };
});
