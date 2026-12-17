import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointer } from 'react';
import { Delete, Check, ChevronLeft } from 'lucide-react';
import { bindGameViewport, gameDelta, viewportTurn } from '../../../engine/core/gameViewport';
import { neutral, stick, type Command, type Point } from '../../../core/navigation/controller';
import { attachKeyboard } from './navigation';
import { useControls } from './controlStore';
import { startControls } from './runtime';
import { t } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

const padName: Partial<Record<Command, string>> = {
  accept: 'A',
  back: 'B',
  alt: 'X',
  info: 'Y',
  start: '菜单',
  view: '视图',
  prev: 'LB',
  next: 'RB',
  center: 'R3',
};
export function KeyHint({ keyName, action }: { keyName: string; action?: Command }) {
  useLocale();
  const device = useControls((s) => s.device);
  const swap = useControls((s) => s.prefs.swapAB);
  if (device === 'touch') return null;
  const binding = action === 'accept' && swap ? 'back' : action === 'back' && swap ? 'accept' : action;
  const label = device === 'gamepad' ? binding && (padName[binding] ? t(padName[binding]!) : undefined) : keyName;
  return label ? <kbd className="ink-key">{label}</kbd> : null;
}
export function Back({
  onClick,
  label = t('返回'),
  keys,
  primary = false,
}: {
  onClick: () => void;
  label?: string;
  keys?: string;
  primary?: boolean;
}) {
  useLocale();
  return (
    <button
      className="ink-back"
      data-key={keys}
      data-command="back"
      data-default={primary || undefined}
      onClick={onClick}
    >
      <ChevronLeft size={18} />
      {label}
      <KeyHint keyName="Esc" action="back" />
    </button>
  );
}

type Input = HTMLInputElement | HTMLTextAreaElement;
const layouts = [
  '莫林叶苏陆李杨张陈赵王周江河风云月山水清明雨雪霜秋寒青白千古长安天南北无名剑尘心',
  'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
  'abcdefghijklmnopqrstuvwxyz0123456789-_/.:',
];
function PadKeyboard({ field, close }: { field: Input; close: () => void }) {
  useLocale();
  const [value, setValue] = useState(field.value);
  const [page, setPage] = useState(0);
  const append = (ch: string) =>
    setValue((v) => (field.maxLength < 0 || v.length + ch.length <= field.maxLength ? v + ch : v));
  const done = () => {
    const proto =
      field instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    close();
  };
  return (
    <div
      data-game-scope="letters"
      data-layer="200"
      className="ink-shade"
      role="dialog"
      aria-modal="true"
      aria-label={t('手柄输入')}
    >
      <section className="ink-paper ink-dialog ink-letters">
        <div className="ink-row">
          <b>{field.placeholder || t('输入文字')}</b>
          <Back onClick={close} label={t('取消')} />
        </div>
        <output>{value || '　'}</output>
        <div className="ink-row">
          <button className="ink-btn" data-command="prev" onClick={() => setPage((page + 2) % 3)}>
            {t('LB 上一页')}
          </button>
          {[t('姓名'), t('大写'), t('小写')][page]}
          <button className="ink-btn" data-command="next" onClick={() => setPage((page + 1) % 3)}>
            {t('下一页 RB')}
          </button>
        </div>
        <div className="ink-char-grid" data-scroll="">
          {Array.from(layouts[page]).map((c, i) => (
            <button
              className="ink-btn"
              key={i}
              data-default={i === 0 || undefined}
              onClick={() => append(c)}
            >
              {c}
            </button>
          ))}
        </div>
        <footer className="ink-row">
          <button
            className="ink-btn"
            data-command="alt"
            onClick={() => setValue((v) => Array.from(v).slice(0, -1).join(''))}
          >
            <Delete size={17} />
            {t('退格 X')}
          </button>
          <button className="ink-btn" onClick={() => setValue('')}>
            {t('清空')}
          </button>
          <button className="ink-btn" onClick={() => append(' ')}>
            {t('空格')}
          </button>
          <button className="ink-primary" data-command="start info" onClick={done}>
            <Check size={17} />
            {t('完成 Y')}
          </button>
        </footer>
      </section>
    </div>
  );
}

export function GameControls() {
  useLocale();
  const [field, setField] = useState<Input | null>(null);
  useLayoutEffect(() => {
    const resetViewport = bindGameViewport();
    attachKeyboard(setField);
    const stop = startControls();
    return () => {
      attachKeyboard(undefined);
      stop();
      resetViewport();
    };
  }, []);
  return field ? <PadKeyboard field={field} close={() => setField(null)} /> : null;
}

/** Pointer capture isolates each thumb from camera gestures, even when it leaves the ring. */
export function Thumbstick({ move }: { move: (v: Point) => void }) {
  useLocale();
  const scale = useControls((s) => s.prefs.stickSize);
  const pointer = useRef<number | null>(null);
  const knob = useRef<HTMLSpanElement>(null);
  const callback = useRef(move);
  callback.current = move;
  const reset = () => {
    pointer.current = null;
    if (knob.current) knob.current.style.transform = '';
    callback.current(neutral);
  };
  useEffect(() => {
    const hide = () => {
      if (document.hidden) reset();
    };
    window.addEventListener('blur', reset);
    window.addEventListener(viewportTurn, reset);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('blur', reset);
      window.removeEventListener(viewportTurn, reset);
      document.removeEventListener('visibilitychange', hide);
      reset();
    };
  }, []);
  function handle(e: ReactPointer<HTMLDivElement>) {
    if (pointer.current !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    const radius = r.width * 0.36;
    const { x, y } = gameDelta(
      (e.clientX - r.left - r.width / 2) / radius,
      (e.clientY - r.top - r.height / 2) / radius
    );
    const p = stick(x, y, 0);
    if (knob.current)
      knob.current.style.transform = 'translate(' + p.x * radius + 'px,' + p.y * radius + 'px)';
    callback.current(stick(x, y, 0.12));
  }
  const release = (e: ReactPointer) => {
    if (e.pointerId === pointer.current) reset();
  };
  return (
    <div
      className="ink-stick"
      aria-label={t('移动摇杆')}
      role="group"
      style={{ width: 'calc(clamp(102px, 29vmin, 164px) * ' + scale / 100 + ')' }}
      onPointerDown={(e) => {
        if (pointer.current !== null || e.button !== 0) return;
        pointer.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        handle(e);
      }}
      onPointerMove={handle}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span ref={knob} />
    </div>
  );
}
