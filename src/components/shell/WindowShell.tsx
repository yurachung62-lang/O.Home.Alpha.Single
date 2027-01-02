'use client';
// 창(윈도우) 모양 — 메인 말고 다른 페이지 (사용자 요청: 「지금 디자인 마음에 들어, 다른 페이지들에도」).
//
// 메인(app/page.tsx)은 위젯 덩어리에 창을 딱 맞추지만, 다른 페이지는 길이가 제각각이라
// 창을 화면에 고정해 두고 **창 안(#appMain)만 스크롤**한다. 창 틀(제목줄·왼쪽 메뉴 칸)은 여기서 그리고,
// 메뉴 내용은 상단바(TopBar)가 포털로 왼쪽 칸에 그려 넣는다 — 메인과 같은 방식·같은 모양.
// 넓은 PC 화면에서만 (좁으면 예전 모양 그대로).
import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

const MIN_W = 1100;

export function WindowShell() {
  const pathname = usePathname();
  const [wide, setWide] = useState(false);
  const [side, setSide] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const on = () => setWide(window.innerWidth >= MIN_W);
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const active = wide && pathname !== '/';

  useEffect(() => {
    document.body.classList.toggle('win-page', active);
    return () => document.body.classList.remove('win-page');
  }, [active]);
  // 자관(캐릭터들이 나오는 페이지)은 모눈 없이 — 그림이 주인공이라 격자가 없는 게 예쁘다 (사용자 요청)
  const noGrid = active && pathname.startsWith('/rels/');
  useEffect(() => {
    document.body.classList.toggle('wp-nogrid', noGrid);
    return () => document.body.classList.remove('wp-nogrid');
  }, [noGrid]);

  // 좁은 창·모바일에서도 창 느낌은 남긴다 (사용자 요청: 「창 디자인이 없어지는 게 아쉽다」) —
  // 페이지 상자 자체를 작은 창으로 (제목줄·모눈은 CSS, 주소 글자만 여기서 넘긴다)
  const compact = !wide;
  useEffect(() => {
    document.body.classList.toggle('win-compact', compact);
    document.body.classList.toggle('wp-nogrid-c', compact && pathname.startsWith('/rels/'));
    document.body.style.setProperty('--wp-addr', JSON.stringify(
      (typeof window !== 'undefined' ? window.location.host : '') + (pathname === '/' ? '' : pathname)));
    return () => { document.body.classList.remove('win-compact'); document.body.classList.remove('wp-nogrid-c'); };
  }, [compact, pathname]);

  // 왼쪽 메뉴 칸을 상단바에 알려 준다 (메인 페이지와 같은 신호)
  useEffect(() => {
    if (!active || !side) return;
    const w = window as unknown as { __ohomeSide?: HTMLElement | null };
    w.__ohomeSide = side;
    window.dispatchEvent(new CustomEvent('ohome-side-slot', { detail: side }));
    return () => {
      if (w.__ohomeSide === side) w.__ohomeSide = null;
      window.dispatchEvent(new CustomEvent('ohome-side-slot', { detail: null }));
    };
  }, [active, side]);

  if (!active) return null;
  return (
    <div className="wp-frame" aria-hidden={false}>
      <div className="mw-bar">
        <span className="mw-dots"><i /><i /><i /></span>
        <span className="mw-addr">{typeof window !== 'undefined' ? window.location.host + pathname : pathname}</span>
        <span className="mw-ctl" aria-hidden>─ ▢ ✕</span>
      </div>
      <aside className="mw-side" ref={setSide} />
    </div>
  );
}
