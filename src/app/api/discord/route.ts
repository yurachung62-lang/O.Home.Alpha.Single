// 디스코드 → 역극 답장 (추가 기능 — 사용자 요청: "디스코드에서 우클릭해서 답장하면 그 채팅방에 그대로 가게").
//
// 흐름
//  1. 역극 글은 Supabase 트리거(discord_on_rp)가 웹후크로 디스코드 채널에 올린다. 끝에 붙는
//     「사이트에서 보기」 링크(…/rp?room=방번호)로 어느 방의 글인지 알 수 있다.
//  2. 디스코드에서 그 메시지를 우클릭 → 앱 → 「역극 답장」을 누르면 디스코드가 이 주소로 요청을 보낸다.
//     → 답장 입력 창(모달)을 띄운다.
//  3. 입력해서 보내면 → Supabase 함수 discord_rp_post가 디스코드 계정에 연결된 회원의 캐릭터로 그 방에 저장한다
//     (캐릭터 고르는 규칙은 홈의 역극 화면과 같다). 저장되면 1번 트리거가 다시 디스코드에 올려 준다.
//
// Vercel 환경변수
//   DISCORD_PUBLIC_KEY  디스코드 개발자 포털 → 앱 → General Information → Public Key
//   DISCORD_APP_ID      같은 화면의 Application ID
//   DISCORD_BOT_TOKEN   Bot → Reset Token으로 받은 토큰 (명령 등록에만 쓴다)
//   DISCORD_RP_SECRET   Supabase discord_webhook.secret 과 같은 값
//
// 명령 등록: 배포 후 브라우저로 /api/discord?register=<DISCORD_RP_SECRET> 를 한 번 열면 된다.
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { rollFromText, type CharStat } from '@/lib/dice';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const COMMAND = '역극 답장';

/** 배포에 올라간 Supabase 연결 설정 (siteMeta와 같은 방식) */
async function supabaseCfg(): Promise<{ url: string; anonKey: string } | null> {
  try {
    const raw = await readFile(path.join(process.cwd(), 'public', 'ohome.config.json'), 'utf8');
    const o = JSON.parse(raw) as Record<string, string>;
    if (o.url && o.anonKey) return { url: o.url.replace(/\/$/, ''), anonKey: o.anonKey };
  } catch { /* 없으면 env */ }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && anonKey ? { url: url.replace(/\/$/, ''), anonKey } : null;
}

/** 디스코드가 보낸 요청인지 서명 확인 (Ed25519) — 아니면 디스코드가 이 주소를 받아 주지 않는다 */
function verified(body: string, sig: string | null, ts: string | null, publicKeyHex: string): boolean {
  if (!sig || !ts || !/^[0-9a-f]{64}$/i.test(publicKeyHex)) return false;
  try {
    const key = crypto.createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(publicKeyHex, 'hex').toString('base64url') },
      format: 'jwk',
    });
    return crypto.verify(null, Buffer.from(ts + body), key, Buffer.from(sig, 'hex'));
  } catch { return false; }
}

const reply = (content: string) =>
  Response.json({ type: 4, data: { content, flags: 64, allowed_mentions: { parse: [] } } });   // 64 = 나만 보이는 답

/** 명령 등록 — /api/discord?register=비밀값 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const key = u.searchParams.get('register');
  const secret = process.env.DISCORD_RP_SECRET;
  if (!key || !secret || key !== secret) return new Response('not found', { status: 404 });
  const appId = process.env.DISCORD_APP_ID;
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!appId || !token) return new Response('DISCORD_APP_ID / DISCORD_BOT_TOKEN 환경변수가 없습니다', { status: 500 });
  const res = await fetch(`https://discord.com/api/v10/applications/${appId}/commands`, {
    method: 'PUT',
    headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([{ name: COMMAND, type: 3 }]),   // 3 = 메시지 우클릭 메뉴
  });
  const text = await res.text();
  return new Response(res.ok ? `등록 완료 — 디스코드에서 메시지 우클릭 → 앱 → 「${COMMAND}」\n\n${text}` : `등록 실패 (${res.status})\n\n${text}`, {
    status: res.ok ? 200 : 500,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}

type Msg = { content?: string; author?: { username?: string } };
interface Interaction {
  type: number;
  data?: {
    name?: string;
    target_id?: string;
    resolved?: { messages?: Record<string, Msg> };
    custom_id?: string;
    components?: { components?: { custom_id?: string; value?: string }[] }[];
  };
  member?: { user?: { id?: string } };
  user?: { id?: string };
}

export async function POST(req: Request) {
  const pub = process.env.DISCORD_PUBLIC_KEY ?? '';
  const body = await req.text();
  if (!verified(body, req.headers.get('x-signature-ed25519'), req.headers.get('x-signature-timestamp'), pub)) {
    return new Response('invalid request signature', { status: 401 });
  }
  let it: Interaction;
  try { it = JSON.parse(body) as Interaction; } catch { return new Response('bad json', { status: 400 }); }

  if (it.type === 1) return Response.json({ type: 1 });   // 디스코드의 연결 확인

  // 메시지 우클릭 → 「역극 답장」 → 입력 창 띄우기
  if (it.type === 2) {
    const msg = it.data?.resolved?.messages?.[it.data?.target_id ?? ''];
    const room = msg?.content?.match(/[?&]room=([A-Za-z0-9_-]+)/)?.[1];
    if (!room) return reply('역극에서 넘어온 메시지에만 답장할 수 있어요. (끝에 「사이트에서 보기」가 붙은 메시지)');
    const title = (msg?.author?.username ?? '').split(' · ').slice(1).join(' · ');
    return Response.json({
      type: 9,
      data: {
        custom_id: `rp:${room}`,
        title: (title ? `「${title}」에 답장` : '역극 답장').slice(0, 45),
        components: [{
          type: 1,
          components: [{
            type: 4, custom_id: 'text', style: 2, label: '내용', required: true, max_length: 1900,
            placeholder: '내 캐릭터로 이 역극방에 보내집니다',
          }],
        }],
      },
    });
  }

  // 입력 창에서 보내기 → 역극방에 저장
  if (it.type === 5) {
    const room = it.data?.custom_id?.startsWith('rp:') ? it.data.custom_id.slice(3) : '';
    const text = it.data?.components?.flatMap(r => r.components ?? []).find(c => c.custom_id === 'text')?.value ?? '';
    const discordId = it.member?.user?.id ?? it.user?.id ?? '';
    const cfg = await supabaseCfg();
    if (!room || !discordId || !cfg) return reply('보내지 못했어요 — 홈 연결 설정을 찾지 못했어요');
    const rpc = (args: Record<string, unknown>) => fetch(`${cfg.url}/rest/v1/rpc/discord_rp_post`, {
      method: 'POST',
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_secret: process.env.DISCORD_RP_SECRET ?? '', p_discord_id: discordId, p_room: room, p_text: text, ...args }),
    });
    try {
      // 다이스 (사이트 역극과 같은 규칙 — lib/dice.ts): 「1d10」「근력 판정」으로 시작하면 여기서 한 번 굴린다.
      // 판정은 말하게 될 캐릭터의 능력치가 필요해서, 먼저 미리 보기로 캐릭터와 능력치를 받아 온다
      let dice: string | undefined;
      // (능력치 이름은 캐릭터마다 다르니 모양만 보고 미리 보기를 부른다 — 굴릴지 말지는 능력치를 받은 뒤 정한다)
      if (/^\s*(?:CCB?\s*<=|\S+?\s*판정(?:\s|$|[+\-])|\d*d\d)/i.test(text)) {
        const pv = await rpc({ p_preview: true });
        const info = (await pv.json().catch(() => null)) as { ok?: boolean; msg?: string; name?: string; stats?: CharStat[] } | null;
        if (!pv.ok || !info) return reply(`보내지 못했어요 (${pv.status})`);
        if (!info.ok) return reply(`보내지 못했어요 — ${info.msg}`);
        const roll = rollFromText(text, info.stats ?? [], info.name);
        if (roll && 'error' in roll) return reply(`보내지 못했어요 — ${roll.error}`);
        dice = roll?.line;
      }
      const res = await rpc(dice ? { p_dice: dice } : {});
      const out = (await res.json().catch(() => null)) as { ok?: boolean; msg?: string } | null;
      if (!res.ok || !out) return reply(`보내지 못했어요 (${res.status}) — Supabase에 discord-rp-reply.sql을 실행했는지 확인해 주세요`);
      return reply(out.ok ? `✓ ${out.msg}${dice ? `\n${dice}` : ''}` : `보내지 못했어요 — ${out.msg}`);
    } catch {
      return reply('보내지 못했어요 — 잠시 뒤 다시 해 주세요');
    }
  }

  return reply('지원하지 않는 요청이에요');
}
