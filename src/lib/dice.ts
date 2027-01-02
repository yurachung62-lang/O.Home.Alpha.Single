// 역극 다이스 (사용자 요청 — 코코포리아처럼 채팅에 1d10, 1d10+1d3, 「근력 판정」을 치면 알아서 굴린다).
//
// 보내는 사람의 브라우저에서 한 번 굴려 결과 줄(dice)을 발화에 같이 저장한다 — 모두가 같은 결과를 본다.
//
// 지원하는 모양 (메시지 맨 앞에서만 알아본다 — 뒤에 설명을 붙여도 된다: 「1d10 공격!」)
//   1d10 · d100 · 2d6+3 · 1d10+1d3-1            → 합계
//   1d100<=50 · 2d6>=7                          → 성공/실패
//   CC<=70 · CC<=근력                           → CoC 판정 (대성공·극단적·어려운·보통 성공·실패·대실패)
//   근력 판정 · STR 판정 · 근력 판정 +20        → 말하는 캐릭터의 능력치로 CoC 판정 (±보정)

export interface CharStat { name: string; value: number }

/** CoC 7판 기본 능력치 — 캐릭터 편집에 기본으로 깔리는 칸 (이름·별칭) */
export const COC_STATS: { name: string; alias: string[] }[] = [
  { name: '근력', alias: ['STR'] },
  { name: '건강', alias: ['CON', '체력'] },
  { name: '크기', alias: ['SIZ'] },
  { name: '민첩성', alias: ['DEX', '민첩'] },
  { name: '외모', alias: ['APP'] },
  { name: '지능', alias: ['INT', '아이디어'] },
  { name: '정신력', alias: ['POW'] },
  { name: '교육', alias: ['EDU', '지식'] },
  { name: '행운', alias: ['LUK', 'LUCK'] },
  { name: '이성', alias: ['SAN'] },
];

const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();

/** 이름(또는 별칭)으로 능력치 찾기 — 없으면 undefined, 기본 능력치 이름이지만 값이 없으면 null */
export function findStat(stats: CharStat[] | undefined, key: string): CharStat | null | undefined {
  const k = norm(key);
  const list = stats ?? [];
  const direct = list.find(s => norm(s.name) === k);
  if (direct) return direct;
  const base = COC_STATS.find(b => norm(b.name) === k || b.alias.some(a => norm(a) === k));
  if (!base) return undefined;
  const byBase = list.find(s => norm(s.name) === norm(base.name) || base.alias.some(a => norm(a) === norm(s.name)));
  return byBase ?? null;
}

const rand = (sides: number) => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return (a[0] % sides) + 1;
};

/** CoC 7판 성공 단계 */
export function cocLevel(roll: number, target: number): string {
  if (roll === 1) return '대성공';
  if (roll === 100 || (target < 50 && roll >= 96)) return '대실패';
  if (roll <= Math.floor(target / 5)) return '극단적 성공';
  if (roll <= Math.floor(target / 2)) return '어려운 성공';
  if (roll <= target) return '보통 성공';
  return '실패';
}

type Roll = { line: string } | { error: string } | null;

const TERM = '(?:\\d*d\\d+|\\d+)';
const EXPR = new RegExp(`^(${TERM}(?:\\s*[+\\-]\\s*${TERM})*)(?:\\s*(<=|>=|<|>)\\s*(\\d+))?(?=\\s|$)`, 'i');

function rollExpr(expr: string): { total: number; detail: string; dice: number } | { error: string } {
  const parts = expr.replace(/\s+/g, '').match(/[+\-]?[^+\-]+/g) ?? [];
  if (parts.length > 20) return { error: '항이 너무 많아요 (20개까지)' };
  let total = 0;
  let count = 0;
  const shown: string[] = [];
  for (const p of parts) {
    const sign = p.startsWith('-') ? -1 : 1;
    const body = p.replace(/^[+\-]/, '');
    const m = body.match(/^(\d*)d(\d+)$/i);
    if (m) {
      const n = m[1] ? parseInt(m[1], 10) : 1;
      const sides = parseInt(m[2], 10);
      if (n < 1 || n > 100) return { error: '주사위 개수는 1~100개까지예요' };
      if (sides < 2 || sides > 10000) return { error: '주사위 면은 2~10000까지예요' };
      const rs = Array.from({ length: n }, () => rand(sides));
      count += n;
      total += sign * rs.reduce((a, b) => a + b, 0);
      shown.push(`${sign < 0 ? '-' : shown.length ? '+' : ''}[${rs.join(',')}]`);
    } else {
      const v = parseInt(body, 10);
      total += sign * v;
      shown.push(`${sign < 0 ? '-' : shown.length ? '+' : ''}${v}`);
    }
  }
  return { total, detail: shown.join(''), dice: count };
}

/**
 * 메시지가 다이스 명령이면 굴린 결과 줄을 돌려준다. 명령이 아니면 null (그냥 보낸다).
 * 명령인데 굴릴 수 없으면 { error } — 보내지 않고 알려 준다.
 * stats: 말하는 캐릭터의 능력치 (지문이면 undefined)
 */
export function rollFromText(input: string, stats?: CharStat[], who?: string): Roll {
  const s = input.trim();
  if (!s) return null;

  // 1) CC<=70 · CC<=근력 · CCB<=... (코코포리아 표기)
  const cc = s.match(/^CCB?\s*<=\s*([^\s+\-]+)\s*([+\-]\s*\d+)?(?=\s|$)/i);
  if (cc) return statCheck(cc[1], cc[2], stats, who);

  // 2) 근력 판정 · STR 판정 · 근력 판정 +20
  const pj = s.match(/^(\S+?)\s*판정\s*([+\-]\s*\d+)?(?=\s|$)/);
  if (pj) {
    const found = findStat(stats, pj[1]);
    if (found === undefined) return null;   // 능력치 이름이 아니면 그냥 말로 본다 (「최종 판정」 같은 대사)
    return statCheck(pj[1], pj[2], stats, who);
  }

  // 3) 주사위 식 — d가 하나라도 있어야 한다 (숫자만 쓴 대사를 굴리지 않게)
  const m = s.match(EXPR);
  if (!m || !/d/i.test(m[1])) return null;
  const r = rollExpr(m[1]);
  if ('error' in r) return r;
  const shownDetail = r.dice === 1 && !/[+\-]/.test(m[1].replace(/^\s*[+\-]/, '')) ? `${r.total}` : `${r.detail} = ${r.total}`;
  let line = `🎲 ${m[1].replace(/\s+/g, '')} → ${shownDetail}`;
  if (m[2]) {
    const t = parseInt(m[3], 10);
    const ok = m[2] === '<=' ? r.total <= t : m[2] === '>=' ? r.total >= t : m[2] === '<' ? r.total < t : r.total > t;
    // 1d100 ≤ 목표치는 CoC 단계로 (코코포리아와 같은 느낌)
    const isD100 = /^1?d100$/i.test(m[1].replace(/\s+/g, '')) && m[2] === '<=';
    line = `🎲 ${m[1].replace(/\s+/g, '')}${m[2]}${t} → ${r.total} → ${isD100 ? cocLevel(r.total, t) : ok ? '성공' : '실패'}`;
  }
  return { line };
}

function statCheck(key: string, mod: string | undefined, stats: CharStat[] | undefined, who?: string): Roll {
  let target: number;
  let label: string;
  if (/^\d+$/.test(key)) {
    target = parseInt(key, 10);
    label = '';
  } else {
    if (!stats) return { error: '능력치 판정은 캐릭터로 말할 때만 할 수 있어요' };
    const st = findStat(stats, key);
    if (!st) return { error: `${who ? `${who}에게 ` : ''}「${key}」 능력치가 없어요 — 캐릭터 편집에서 넣어 주세요` };
    target = st.value;
    label = st.name;
  }
  const bonus = mod ? parseInt(mod.replace(/\s+/g, ''), 10) : 0;
  const t = Math.max(0, target + bonus);
  const roll = rand(100);
  const tgt = bonus ? `${target}${bonus > 0 ? '+' : ''}${bonus}=${t}` : `${t}`;
  if (/^\d+$/.test(key)) return { line: `🎲 CC<=${tgt} → ${roll} → ${cocLevel(roll, t)}` };
  return { line: `🎲 ${label} 판정 (${tgt}) → 1d100 = ${roll} → ${cocLevel(roll, t)}` };
}
