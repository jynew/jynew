import React, { useEffect, useRef, useState } from 'react';
import { t } from '../../core/i18n';
import {
  getSoftwareCursorEnabled,
  softwareCursorSupported,
  subscribeSoftwareCursor,
  toggleSoftwareCursor,
} from '../../platform/softwareCursor';
import { useGameStore } from '../../store/gameStore';

type CursorKind = 'arrow' | 'pointer' | 'text';

function detectCursorKind(target: EventTarget | null): CursorKind {
  if (!(target instanceof Element)) return 'arrow';
  if (
    target.closest(
      'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, [contenteditable="true"], .monaco-editor'
    )
  ) {
    return 'text';
  }
  if (target.closest('button, a, [role="button"], select, summary, label')) {
    return 'pointer';
  }
  return 'arrow';
}

function isEditableElement(el: Element | null): boolean {
  if (!el) return false;
  return Boolean(
    el.closest(
      'input, textarea, select, [contenteditable="true"], .monaco-editor'
    )
  );
}

/**
 * Desktop failsafe software cursor rendered above all DOM & WebGL layers.
 * Protects players on Windows when Steam's overlay / GPU driver MPO hides the
 * OS hardware cursor plane in fullscreen. Toggle anytime via F9 or Settings.
 */
export const SoftwareCursorOverlay: React.FC = () => {
  const supported = softwareCursorSupported();
  const [enabled, setEnabled] = useState(() => getSoftwareCursorEnabled());
  const cursorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!supported) return;
    setEnabled(getSoftwareCursorEnabled());
    return subscribeSoftwareCursor(setEnabled);
  }, [supported]);

  useEffect(() => {
    if (!supported) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'F9' || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      if (isEditableElement(document.activeElement)) return;
      e.preventDefault();
      const next = toggleSoftwareCursor();
      useGameStore
        .getState()
        .pushToast(
          next
            ? t('已开启游戏内软绘指针（按 F9 可切回系统原生）')
            : t('已切回系统原生指针'),
          'info'
        );
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [supported]);

  useEffect(() => {
    if (!supported || !enabled) {
      delete document.documentElement.dataset.softwareCursor;
      return;
    }
    document.documentElement.dataset.softwareCursor = 'true';

    let lastKind: CursorKind = 'arrow';
    const onMove = (e: PointerEvent | MouseEvent) => {
      const node = cursorRef.current;
      if (!node) return;
      node.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
      node.style.opacity = '1';
      const kind = detectCursorKind(e.target);
      if (kind !== lastKind) {
        lastKind = kind;
        node.dataset.kind = kind;
      }
    };
    const onHide = () => {
      const node = cursorRef.current;
      if (node) node.style.opacity = '0';
    };

    window.addEventListener('pointermove', onMove, { capture: true, passive: true });
    window.addEventListener('mousemove', onMove, { capture: true, passive: true });
    document.addEventListener('mouseleave', onHide);
    window.addEventListener('blur', onHide);

    return () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('mouseleave', onHide);
      window.removeEventListener('blur', onHide);
      delete document.documentElement.dataset.softwareCursor;
    };
  }, [supported, enabled]);

  if (!supported || !enabled) return null;

  return (
    <div
      ref={cursorRef}
      className="software-cursor-layer"
      data-kind="arrow"
      data-testid="software-cursor-overlay"
      aria-hidden="true"
    >
      <svg className="sc-arrow" width="24" height="24" viewBox="0 0 24 24" fill="none">
        <path
          d="M4 2L4 19L8.4 14.8L11.6 21.2L14.2 19.9L11.1 13.7L17.4 13.7L4 2Z"
          fill="#fbf4e4"
          stroke="#19130f"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      </svg>
      <svg className="sc-pointer" width="24" height="24" viewBox="0 0 24 24" fill="none" style={{ marginLeft: '-7px' }}>
        <path
          d="M9 3C9 2.2 9.7 1.5 10.5 1.5C11.3 1.5 12 2.2 12 3V9.5H12.8C13.6 9.5 14.2 10.1 14.2 10.9C14.8 10.6 15.5 10.7 16 11.2C16.6 10.9 17.4 11.1 17.8 11.7C18.5 11.5 19.2 12 19.3 12.8L19.6 16.2C19.8 18.8 17.8 21 15.2 21H11.5C9.5 21 8 19.8 7 18.2L4.2 13.7C3.8 13 4 12.1 4.7 11.7C5.4 11.3 6.3 11.5 6.8 12.1L9 14.5V3Z"
          fill="#fbf4e4"
          stroke="#19130f"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
      </svg>
      <svg className="sc-text" width="16" height="24" viewBox="0 0 16 24" fill="none" style={{ marginLeft: '-8px', marginTop: '-12px' }}>
        <path
          d="M4 3H12M8 3V21M4 21H12"
          stroke="#19130f"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <path
          d="M4 3H12M8 3V21M4 21H12"
          stroke="#fbf4e4"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
};
