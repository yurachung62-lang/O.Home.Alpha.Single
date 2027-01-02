'use client';
// 메인 페이지 (4.0 위젯 시스템) — 고정 요소(배너·회원정보창) + 자유 배치 위젯 + 편집모드
import React, { useEffect, useState } from 'react';
import { useMainStore, WidgetConf, WidgetType, WIDGET_META, MULTI_TYPES, widgetLabel } from '@/lib/mainStore';
import { WidgetFrame } from '@/components/main/WidgetFrame';
import { renderWidget } from '@/components/main/widgets';
import { MemberBox } from '@/components/main/MemberBox';
import { Modal, ConfirmModal } from '@/components/ui/Modal';
import { KRadio } from '@/components/ui/Kit';
import { useToast } from '@/components/ui/Toast';

const ADDABLE: WidgetType[] = ['banner', 'memo', 'dday', 'ddaytext', 'todo', 'upcoming', 'freetext', 'deco', 'diary', 'latest', 'x'];   // banner: 여러 개 추가 (v2.0 사용자 요청)
/** 내용 설정 모달이 있는 위젯 — 우클릭 「설정」 노출 대상 (v1.9) */
const EDITABLE: WidgetType[] = ['banner', 'memo', 'dday', 'ddaytext', 'todo', 'freetext', 'deco', 'x'];

export default function MainPage() {
  const { state, editOn, gridOn, updateWidget, addWidget, removeWidget } = useMainStore();
  const toast = useToast();
  const [ctx, setCtx] = useState<{ id: string; x: number; y: number } | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addType, setAddType] = useState<WidgetType>('freetext');
  const [addCol, setAddCol] = useState<'1' | '2' | '3'>('3');
  const [delAsk, setDelAsk] = useState<WidgetConf | null>(null);   // 우클릭 삭제 경고 (v1.9)

  // 위젯 추가 — 상단바의 [＋ 위젯] 버튼(그리드 토글 왼쪽)이 이벤트로 연다 (v1.9 사용자 확정)
  useEffect(() => {
    const open = () => setAddOpen(true);
    window.addEventListener('ohome-add-widget', open);
    return () => window.removeEventListener('ohome-add-widget', open);
  }, []);

  // 모달을 열 때 선택돼 있던 종류가 이미 추가된 것이면 항상 가능한 자유 텍스트로 (v1.9)
  useEffect(() => {
    if (!addOpen) return;
    if (!MULTI_TYPES.includes(addType) && state.widgets.some(w => w.type === addType)) setAddType('freetext');
  }, [addOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const enabled = state.widgets.filter(w => w.enabled);
  const byCol = (c: 1 | 2 | 3) => enabled.filter(w => w.col === c);
  const mOrder = (id: string) => {
    const i = state.mobileOrder.indexOf(id);
    // 순서 목록에 없는 배너는 맨 위로 — 목록 밖 위젯은 맨 뒤라서 메인 배너가 바닥에 깔렸다 (사용자 제보)
    if (i === -1) return state.widgets.find(w => w.id === id)?.type === 'banner' ? -1 : 99;
    return i;
  };

  // 우클릭 겹침 순서 조정 (v1.8) — z가 있는 위젯들 사이에서 이동
  const zOp = (mode: 'top' | 'bottom' | 'up' | 'down') => {
    if (!ctx) return;
    const all = enabled.filter(w => w.z != null);
    const me = enabled.find(w => w.id === ctx.id);
    if (!me) return;
    const zs = all.map(w => w.z!) ;
    const cur = me.z ?? 0;
    if (mode === 'top') updateWidget(me.id, { z: (zs.length ? Math.max(...zs) : 0) + 1 });
    if (mode === 'bottom') updateWidget(me.id, { z: Math.max(0, (zs.length ? Math.min(...zs) : 1) - 1) });
    if (mode === 'up') {
      const hi = zs.filter(z => z > cur);
      if (hi.length) {
        const nz = Math.min(...hi);
        const other = all.find(w => w.z === nz)!;
        updateWidget(other.id, { z: cur });
        updateWidget(me.id, { z: nz });
      }
    }
    if (mode === 'down') {
      const lo = zs.filter(z => z < cur);
      if (lo.length) {
        const nz = Math.max(...lo);
        const other = all.find(w => w.z === nz)!;
        updateWidget(other.id, { z: cur });
        updateWidget(me.id, { z: nz });
      }
    }
    setCtx(null);
  };

  const frame = (w: WidgetConf, className?: string) => (
    <WidgetFrame key={w.id} conf={w} mobileOrder={mOrder(w.id)} className={className}
      onCtx={(id, x, y) => {
        // 우클릭 시 z 기본값 부여 (겹침 조정 대상화)
        if (state.widgets.find(v => v.id === id)?.z == null) {
          const zs = enabled.map(v => v.z ?? 0);
          updateWidget(id, { z: Math.max(...zs, 0) + 1 });
        }
        setCtx({ id, x, y });
      }}>
      {renderWidget(w)}
    </WidgetFrame>
  );

  // PC 절대배치 (v1.9 사용자 확정) — 모든 위젯에 절대 좌표가 있으면 캔버스 모드:
  // 문서 흐름 없음(겹침 허용·서로 밀지 않음). 좌표가 없는 저장분은 아래 effect가
  // 기존 열 흐름 렌더 위치를 1회 스냅샷해 마이그레이션. 모바일은 CSS가 흐름 스택으로 복원.
  const absMode = enabled.length > 0 && enabled.every(w => w.ax != null && w.ay != null);
  const gridRef = React.useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (absMode) return;
    const t = setTimeout(() => {
      const gr = gridRef.current?.getBoundingClientRect();
      if (!gr || gr.width < 100) return;   // 모바일/미측정 상태에서는 스냅샷하지 않음
      enabled.forEach(w => {
        if (w.ax != null) return;
        const el = document.querySelector(`[data-wid="${w.id}"]`);
        if (!el) return;
        const r = el.getBoundingClientRect();
        updateWidget(w.id, {
          ax: Math.round(r.left - gr.left), ay: Math.round(r.top - gr.top),
          w: w.w ?? Math.max(160, Math.round(r.width)), h: w.h ?? Math.max(80, Math.round(r.height)),
          tx: 0, ty: 0,
        }, { persist: true });
      });
    }, 250);   // 폰트·이미지 로드 후 안정된 레이아웃에서 측정
    return () => clearTimeout(t);
  }, [absMode, enabled.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const canvasH = absMode
    ? Math.max(400, ...enabled.map(w => (w.ay ?? 0) + (w.h ?? 200))) + 40
    : undefined;

  /* 화면 맞춤 보기 (사용자 요청 — "내 컴퓨터에선 항상 쏠려서 보인다, 모든 컴퓨터에서 균일하게").
     보기 모드(편집모드 아님)의 PC에서는 배치된 위젯 전체(캔버스 밖으로 나간 꾸미기 포함)를 한 덩어리로 보고,
     화면 가운데에 오도록 옮기고, 창이 작으면 줄인다. 큰 화면에서는 1.2배까지만 키운다 (1.4배는 부담스럽고 1배는 허하다 — 사용자 확정). 배치 좌표는 건드리지 않는다 —
     편집모드를 켜면 지금까지와 같은 1180px 캔버스로 돌아온다. 모바일(620px 이하)은 기존 흐름 스택 그대로 */
  const fitRef = React.useRef<HTMLDivElement>(null);
  /* 창(윈도우) 모양 메인 (사용자 요청 — "위에 GNB가 있어서 붕 뜬다, 윈도우 창 띄우듯 하고 왼쪽에 메뉴") —
     보기 모드 PC에서는 위젯 판을 창 하나에 담고, 창 왼쪽에 메뉴(상단바가 포털로 그려 넣는다 — TopBar.tsx)를 둔다.
     창 크기는 위젯 덩어리에 딱 맞춰, 화면 가운데에. 편집모드·모바일은 예전 모양 그대로 */
  const [fit, setFit] = useState<{ s: number; dx: number; dy: number; H: number; wx: number; wy: number; ww: number; wh: number } | null>(null);
  const [sideEl, setSideEl] = useState<HTMLElement | null>(null);
  useEffect(() => {
    (window as unknown as { __ohomeSide?: HTMLElement | null }).__ohomeSide = sideEl;
    window.dispatchEvent(new CustomEvent('ohome-side-slot', { detail: sideEl }));
  }, [sideEl]);
  useEffect(() => () => {
    (window as unknown as { __ohomeSide?: HTMLElement | null }).__ohomeSide = null;
    window.dispatchEvent(new CustomEvent('ohome-side-slot', { detail: null }));
  }, []);
  // 창이 너무 작아질 만큼 좁은 PC 창 — 창 모양 대신 모바일처럼 한 줄로 쌓는다 (사용자 요청: 좁히면 잘리고 작아져 안 예쁨)
  const [stack, setStack] = useState(false);
  const boxKey = enabled.map(w => `${w.type}:${w.ax},${w.ay},${w.w},${w.h},${w.tx},${w.ty}`).join('|');
  useEffect(() => {
    const main = document.getElementById('appMain');
    if (!absMode || editOn || !main) { setFit(null); setStack(false); return; }
    const calc = () => {
      // 가운데 맞춤은 스크롤바 자리(gutter)까지 포함한 전체 폭 기준 — 안 그러면 왼쪽으로 몇 px 치우친다
      const W = main.clientWidth, H = main.clientHeight, FW = main.offsetWidth;
      const vis = enabled.filter(w => w.type !== 'menu');   // 메뉴 위젯은 PC에서 숨김
      if (W <= 620 || H < 200 || !vis.length) { setFit(null); setStack(false); return; }
      const l = Math.min(...vis.map(w => (w.ax ?? 0) + (w.tx ?? 0)));
      const t = Math.min(...vis.map(w => (w.ay ?? 0) + (w.ty ?? 0)));
      const r = Math.max(...vis.map(w => (w.ax ?? 0) + (w.tx ?? 0) + (w.w ?? 200)));
      const b = Math.max(...vis.map(w => (w.ay ?? 0) + (w.ty ?? 0) + (w.h ?? 200)));
      const bw = Math.max(1, r - l), bh = Math.max(1, b - t);
      // 창 치수: 바깥 여백 PAD · 제목줄 BAR · 왼쪽 메뉴 SIDE · 안쪽 여백 CP · 테두리 BD(양쪽 합)
      // 위쪽은 오른쪽 위 알약(알림·프로필)과 겹치지 않게 조금 더 비운다 (PADT)
      const PAD = 26, PADT = 64, BAR = 34, SIDE = 184, CP = 22, BD = 4;
      const aw = W - PAD * 2 - SIDE - CP * 2 - BD, ah = H - PADT - PAD - BAR - CP * 2 - BD;
      const raw = Math.min(aw / bw, ah / bh);
      // 너무 작게 줄어들면(글씨가 안 읽힐 만큼) 창 모양을 접고 한 줄 쌓기로 — 잘려 나가는 것도 막는다
      if (aw / bw < 0.62) { setFit(null); setStack(true); return; }
      setStack(false);
      const s = Math.min(1, Math.max(0.45, raw));   // 키우지는 않는다 — 창 모양이 되니 1.2배 채움은 필요 없다 (사용자 확정)
      const cw = s * bw + CP * 2, ch = Math.max(s * bh + CP * 2, 300);
      const ww = SIDE + cw + BD, wh = BAR + ch + BD;
      // 창 안 콘텐츠 칸 기준 좌표 — 덩어리가 칸 가운데에
      setFit({ s, dx: (cw - s * bw) / 2 - s * l, dy: (ch - s * bh) / 2 - s * t, H,
        wx: Math.max(PAD / 2, (FW - ww) / 2), wy: Math.max(PAD / 2, PADT + (H - PADT - PAD - wh) / 2), ww, wh });
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(main);
    return () => ro.disconnect();
  }, [absMode, editOn, boxKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    document.body.classList.toggle('main-stack', stack);
    return () => document.body.classList.remove('main-stack');
  }, [stack]);
  useEffect(() => {
    document.body.classList.toggle('main-fit', !!fit);
    return () => document.body.classList.remove('main-fit');
  }, [!!fit]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="page page-main-wrap" onClick={() => setCtx(null)}>
      <div ref={fitRef} className="main-fit-box" style={fit ? { height: fit.H } : undefined}>
      {fit && (
        <div className="mw" style={{ left: fit.wx, top: fit.wy, width: fit.ww, height: fit.wh }}>
          <div className="mw-bar">
            <span className="mw-dots"><i /><i /><i /></span>
            <span className="mw-addr">{typeof window !== 'undefined' ? window.location.host : ''}</span>
            <span className="mw-ctl" aria-hidden>─ ▢ ✕</span>
          </div>
          <aside className="mw-side" ref={setSideEl} />
        </div>
      )}
      <div ref={gridRef} className={`main-grid ${absMode ? 'abs' : ''} ${gridOn ? 'gridlines' : ''}`}
        style={fit
          // 창의 콘텐츠 칸(제목줄 아래 · 메뉴 오른쪽) 기준으로 옮긴다
          ? { margin: 0, width: 1120, height: canvasH, transformOrigin: '0 0', position: 'absolute', left: 0, top: 0,
              transform: `translate(${fit.wx + 2 + 184 + fit.dx}px, ${fit.wy + 2 + 34 + fit.dy}px) scale(${fit.s})` }
          : { marginTop: 12, ...(canvasH ? { height: canvasH } : {}) }}>
        {absMode ? (
          /* 절대배치 캔버스 — 위젯 전부 직속, 좌표는 각자 ax/ay */
          enabled.map(w =>
            w.type === 'member'
              ? <WidgetFrame key={w.id} conf={w} mobileOrder={-1} onCtx={(id, x, y) => setCtx({ id, x, y })}><MemberBox /></WidgetFrame>
              : frame(w, w.type === 'menu' ? 'wgt-hide-pc' : undefined))
        ) : (
          <>
            {/* (마이그레이션 전 1회용) 기존 열 흐름 렌더 — 위치 스냅샷 후 절대배치로 전환 */}
            <div>
              {byCol(1).map(w => frame(w, w.type === 'menu' ? 'wgt-hide-pc' : undefined))}
            </div>
            <div>
              {byCol(2).map(w =>
                w.type === 'banner' ? frame(w) : null
              )}
              <div className="g2" style={{ marginTop: 10 }}>
                {byCol(2).filter(w => w.type !== 'banner').map(w => frame(w))}
              </div>
            </div>
            <div>
              {byCol(3).map(w =>
                w.type === 'member'
                  ? <WidgetFrame key={w.id} conf={w} mobileOrder={-1} onCtx={(id, x, y) => setCtx({ id, x, y })}><MemberBox /></WidgetFrame>
                  : frame(w)
              )}
            </div>
          </>
        )}
      </div>
      </div>

      {/* 우클릭 컨텍스트 메뉴 (겹침 순서 v1.8 · 그리드 무시 v1.9 · 설정·삭제 v1.9 사용자 확정) */}
      {ctx && (() => {
        const me = enabled.find(w => w.id === ctx.id);
        if (!me) return null;
        return (
          <div className="ctx-menu on" style={{ left: ctx.x, top: ctx.y }} onClick={e => e.stopPropagation()}>
            {/* 어떤 위젯인지 표시 — 중복 추가 위젯은 번호로 구분 (v1.9) */}
            <div className="ctx-ttl">{widgetLabel(state.widgets, me)}</div>
            <div className="sep" />
            <button onClick={() => zOp('top')}>맨위로</button>
            <button onClick={() => zOp('up')}>위로</button>
            <button onClick={() => zOp('down')}>아래로</button>
            <button onClick={() => zOp('bottom')}>맨아래로</button>
            {/* 텍스트·이미지 같은 장식 요소를 그리드에 안 붙게 자유 배치 (v1.9 사용자 확정) */}
            <button onClick={() => { updateWidget(me.id, { freeMove: !me.freeMove }); setCtx(null); }}>
              {me.freeMove ? '그리드 반영' : '그리드 무시'}
            </button>
            {(EDITABLE.includes(me.type) || !me.fixed) && <div className="sep" />}
            {/* 내용 편집 — 편집모드에서도 우클릭으로 설정 모달을 연다 (v1.9 사용자 확정) */}
            {EDITABLE.includes(me.type) && (
              <button onClick={() => {
                window.dispatchEvent(new CustomEvent('ohome-widget-edit', { detail: { id: me.id } }));
                setCtx(null);
              }}>설정</button>
            )}
            {!me.fixed && (
              <button className="danger" onClick={() => { setDelAsk(me); setCtx(null); }}>위젯 삭제</button>
            )}
          </div>
        );
      })()}

      {/* 위젯 삭제 경고 (v1.9 — 모든 삭제는 경고 모달) */}
      <ConfirmModal open={delAsk !== null}
        title={`「${delAsk ? widgetLabel(state.widgets, delAsk) : ''}」 위젯을 삭제할까요?`}
        body="위젯이 메인에서 삭제됩니다. 삭제는 편집 종료 시 「저장 후 종료」를 선택해야 확정되고, 「저장하지 않고 종료」를 선택하면 되돌아옵니다."
        onClose={() => setDelAsk(null)}
        buttons={[
          { label: 'DELETE', kind: 'accent', onClick: () => { if (delAsk) removeWidget(delAsk.id); setDelAsk(null); toast('위젯이 삭제되었습니다 — 편집 종료 시 저장하면 확정됩니다'); } },
          { label: 'CANCEL', kind: 'ghost', onClick: () => setDelAsk(null) },
        ]} />

      {/* 위젯 추가 모달 (4.0 · 중복 방지 v1.9 — 이미지·자유 텍스트만 여러 개 가능) */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} small
        title="위젯 추가" desc="종류와 배치 열을 선택 — 이미 추가한 위젯은 다시 추가할 수 없음 (이미지·자유 텍스트 제외)"
        actions={<>
          <button className="btn btn-ghost" onClick={() => setAddOpen(false)}>CANCEL</button>
          <button className="btn btn-dark" onClick={() => {
            if (!MULTI_TYPES.includes(addType) && state.widgets.some(w => w.type === addType)) return;
            const id = addWidget(addType, Number(addCol) as 1 | 2 | 3);
            setAddOpen(false);
            toast('위젯이 추가되었습니다 — 우클릭 메뉴에서 설정·삭제할 수 있습니다');
            // 추가 위치가 화면 밖(열 하단)일 수 있어 새 위젯으로 스크롤 (v1.9 사용자 피드백)
            setTimeout(() => document.querySelector(`[data-wid="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120);
          }}>ADD</button>
        </>}>
        <div style={{ display: 'grid', gap: 7, marginBottom: 14 }}>
          {ADDABLE.map(t => {
            const taken = !MULTI_TYPES.includes(t) && state.widgets.some(w => w.type === t);
            return (
              <KRadio key={t} name="wgt-type" value={t} current={addType} disabled={taken}
                onChange={v => setAddType(v as WidgetType)}
                label={<span>
                  <b style={{ fontSize: 12.5 }}>{WIDGET_META[t].title}</b>{' '}
                  <small style={{ color: 'var(--faint)', fontSize: 10.5 }}>{WIDGET_META[t].desc}</small>
                  {taken && <span className="pill" style={{ marginLeft: 6 }}>추가됨</span>}
                  {MULTI_TYPES.includes(t) && <span className="pill" style={{ marginLeft: 6 }}>중복 추가 가능</span>}
                </span>} />
            );
          })}
        </div>
        <div style={{ display: 'flex', gap: 16 }}>
          <KRadio name="wgt-col" value="1" current={addCol} onChange={v => setAddCol(v as '1')} label="왼쪽 열" />
          <KRadio name="wgt-col" value="2" current={addCol} onChange={v => setAddCol(v as '2')} label="중앙" />
          <KRadio name="wgt-col" value="3" current={addCol} onChange={v => setAddCol(v as '3')} label="오른쪽 열" />
        </div>
      </Modal>
    </section>
  );
}
