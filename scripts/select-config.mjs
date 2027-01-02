// 같은 코드로 홈을 여러 개 굴리기 (사용자 요청 — HAZALE 예비 홈 haza1e를 Firebase로).
// 배포(Vercel 프로젝트)마다 환경변수 OHOME_CONFIG_JSON으로 연결 정보를 고른다:
//   · 없으면  → 저장소에 있는 public/ohome.config.json 그대로 (원래 홈 hazale)
//   · "none"  → 연결 파일을 빼고 빌드 — 처음 설치 화면이 뜬다
//   · JSON    → 그 내용으로 public/ohome.config.json을 덮어쓰고 빌드
import { writeFileSync, rmSync } from 'node:fs';
const v = process.env.OHOME_CONFIG_JSON;
const file = new URL('../public/ohome.config.json', import.meta.url);
if (v === undefined || v === '') {
  // 그대로
} else if (v.trim() === 'none') {
  rmSync(file, { force: true });
  console.log('[select-config] 연결 파일 없이 빌드 (설치 화면)');
} else {
  JSON.parse(v);   // 잘못된 값이면 빌드를 멈춘다
  writeFileSync(file, v.trim() + '\n');
  console.log('[select-config] 환경변수의 연결 정보로 빌드');
}
