---
schema_version: 1
issue_id: 20261114-pdf-font-v10
title: 기획안 PDF 내보내기의 한글 글꼴 등록 누락
project_path: /Users/ilim/dev/kolmar/customer-mail-ai
component: presentation artifact export
status: mitigated
cause_status: confirmed
verification_status: passed
opened_at: 2026-11-14
updated_at: 2026-11-14
tags: [troubleshooting, document-export]
evidence_refs:
  - id: E1
    type: tool_result
    session_id: null
    resolution: pending
    command: artifactSession presentation.export format=pdf
    excerpt: "No embeddable PDF font is registered for normal 400 17px IBM Plex Sans KR"
  - id: E2
    type: tool_result
    session_id: null
    resolution: pending
    command: artifact_session import @oai/artifact-tool
    excerpt: 'Importing module "node:process" is not allowed in node_repl'
  - id: E3
    type: tool_result
    session_id: null
    resolution: pending
    command: local Artifact Tool PDF export after explicit font registration
    excerpt: "Cannot find module '#standard-fonts/Helvetica'"
  - id: E4
    type: test_result
    command: bundled soffice conversion, pypdf, pdffonts, pdftoppm
    path: ../planning/proposal-v10.pdf
    sha256: 5045198a3f18d3a2dcc7931ec5a22c17bc2d1bae6ad6b4c9d00d6a416b283939
    result: 14 pages; IBM Plex Sans KR Regular/Bold embedded; text extraction and visual review passed
---

# 기획안 PDF 내보내기의 한글 글꼴 등록 누락

14장 PPTX 수정과 PNG 렌더는 성공했지만 동일 세션의 PDF 내보내기는 임베딩용 글꼴 미등록 오류로 실패했다.[E1] 세션에서 패키지를 직접 불러와 등록하려는 시도도 모듈 허용 제약으로 실패했다.[E2]

기존 설치된 IBM Plex Sans KR의 Regular/Medium/SemiBold/Bold TTF를 확인했다. 로컬 내보내기에서 글꼴을 등록했으나 기본 Helvetica 리소스의 모듈 해석 실패가 추가로 발생했다.[E3] `Presentation.load(path)`는 Node API 설치를 요구했으므로 문서화된 `PresentationFile.importPptx(FileBlob.load(...))`로 읽기를 전환했지만 PDF 리소스 오류는 남았다.

검증을 통과한 PPTX를 번들 `soffice`로 PDF 변환했다. 별도 사용자 프로필과 기존 글꼴 디렉터리를 지정한 Fontconfig를 사용했고, 새 패키지·폰트 설치나 번들 수정은 하지 않았다. PPTX 내용도 변경하지 않았다. PDF 14장, 한글 텍스트 추출, IBM Plex Sans KR Regular/Bold 임베딩과 전체 페이지의 시각 검토를 확인했다.[E4]

사용자는 PPTX/PDF 산출물을 요청했다. 오류 확인·대안 선택·스크립트 작성·검증은 AI가 수행했다. 산출물 생성은 완료됐으나 라이브 세션의 글꼴 등록 및 로컬 PDF 리소스 문제 자체는 해결하지 않았으므로 상태는 `mitigated`다. E1~E3의 대화 원문 식별자 연결은 미확인 상태로 남긴다.
