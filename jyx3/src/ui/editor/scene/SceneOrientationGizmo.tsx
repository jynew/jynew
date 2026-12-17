import React from 'react';
import type { EditorCameraState, EditorCameraViewPreset } from '../../../engine/core/types';
import { t } from '../../../core/i18n';
import { useLocale } from '../../common/useI18n';

interface SceneOrientationGizmoProps {
  cameraState: EditorCameraState | null;
  onSelectView: (preset: EditorCameraViewPreset) => void;
}

interface ProjectedAxis {
  key: string;
  label: string;
  preset: EditorCameraViewPreset;
  color: string;
  positive: boolean;
  sx: number;
  sy: number;
  depth: number;
}

const AXES: Array<{
  key: string;
  label: string;
  preset: EditorCameraViewPreset;
  vec: [number, number, number];
  color: string;
  positive: boolean;
}> = [
  { key: '+x', label: 'X', preset: 'right', vec: [1, 0, 0], color: '#ef4444', positive: true },
  { key: '-x', label: '-X', preset: 'left', vec: [-1, 0, 0], color: '#7f1d1d', positive: false },
  { key: '+y', label: 'Y', preset: 'top', vec: [0, 1, 0], color: '#22c55e', positive: true },
  { key: '-y', label: '-Y', preset: 'bottom', vec: [0, -1, 0], color: '#14532d', positive: false },
  { key: '+z', label: 'Z', preset: 'front', vec: [0, 0, 1], color: '#3b82f6', positive: true },
  { key: '-z', label: '-Z', preset: 'back', vec: [0, 0, -1], color: '#1e3a8a', positive: false },
];

function dot3(a: [number, number, number], b: [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * Unity-style interactive 3D Scene View Orientation Gizmo (SVG projected from live camera basis).
 * Click any axis cone (+X/-X/+Y/-Y/+Z/-Z) to align the camera, or click center cube for Persp view.
 */
export const SceneOrientationGizmo: React.FC<SceneOrientationGizmoProps> = ({
  cameraState,
  onSelectView,
}) => {
  useLocale();
  const right: [number, number, number] = cameraState?.right ?? [0.78, 0, 0.62];
  const up: [number, number, number] = cameraState?.up ?? [-0.36, 0.81, 0.45];
  const forward: [number, number, number] = cameraState?.forward ?? [0.5, -0.58, -0.64];

  const cx = 42;
  const cy = 40;
  const radius = 26;

  const projected: ProjectedAxis[] = AXES.map((a) => {
    const xCam = dot3(a.vec, right);
    const yCam = dot3(a.vec, up);
    const zCam = dot3(a.vec, forward);
    return {
      key: a.key,
      label: a.label,
      preset: a.preset,
      color: a.color,
      positive: a.positive,
      sx: cx + xCam * radius,
      sy: cy - yCam * radius,
      depth: -zCam,
    };
  }).sort((a, b) => a.depth - b.depth);

  const viewLabel = cameraState?.viewLabel || 'Persp';

  return (
    <div
      data-testid="scene-orientation-gizmo"
      className="pointer-events-auto flex flex-col items-center rounded-xl border border-stone-700/70 bg-stone-950/75 px-1.5 pt-1 pb-1.5 shadow-lg backdrop-blur-sm select-none"
      title={t('Unity 视角方位器：点击坐标轴对齐正交视角，点击中心方块回到透视视角')}
    >
      <svg width={84} height={80} viewBox="0 0 84 80" className="overflow-visible">
        {/* Back axes first */}
        {projected
          .filter((a) => a.depth < 0)
          .map((a) => (
            <g
              key={a.key}
              onClick={() => onSelectView(a.preset)}
              className="cursor-pointer opacity-75 transition-opacity hover:opacity-100"
            >
              <line
                x1={cx}
                y1={cy}
                x2={a.sx}
                y2={a.sy}
                stroke={a.color}
                strokeWidth={a.positive ? 2.2 : 1.4}
                strokeLinecap="round"
              />
              <circle
                cx={a.sx}
                cy={a.sy}
                r={a.positive ? 7.5 : 5}
                fill={a.color}
                stroke="#0c0a09"
                strokeWidth={1}
              />
              {a.positive && (
                <text
                  x={a.sx}
                  y={a.sy + 3}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize={8.5}
                  fontWeight={700}
                  style={{ pointerEvents: 'none' }}
                >
                  {a.label}
                </text>
              )}
            </g>
          ))}

        {/* Center Pivot Cube */}
        <g
          onClick={() => onSelectView('persp')}
          className="cursor-pointer transition-transform hover:scale-105"
        >
          <rect
            x={cx - 7}
            y={cy - 7}
            width={14}
            height={14}
            rx={2.5}
            fill="#44403c"
            stroke="#a8a29e"
            strokeWidth={1.2}
          />
        </g>

        {/* Front axes on top */}
        {projected
          .filter((a) => a.depth >= 0)
          .map((a) => (
            <g
              key={a.key}
              onClick={() => onSelectView(a.preset)}
              className="cursor-pointer transition-opacity hover:opacity-90"
            >
              <line
                x1={cx}
                y1={cy}
                x2={a.sx}
                y2={a.sy}
                stroke={a.color}
                strokeWidth={a.positive ? 2.4 : 1.6}
                strokeLinecap="round"
              />
              <circle
                cx={a.sx}
                cy={a.sy}
                r={a.positive ? 8 : 5.5}
                fill={a.color}
                stroke="#0c0a09"
                strokeWidth={1}
              />
              {a.positive && (
                <text
                  x={a.sx}
                  y={a.sy + 3}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize={8.5}
                  fontWeight={700}
                  style={{ pointerEvents: 'none' }}
                >
                  {a.label}
                </text>
              )}
            </g>
          ))}
      </svg>

      <button
        type="button"
        onClick={() => onSelectView(viewLabel === 'Persp' ? 'top' : 'persp')}
        className="mt-0.5 rounded bg-stone-900/90 px-2 py-0.5 text-[10px] font-semibold text-stone-300 transition hover:bg-stone-800 hover:text-amber-200"
        title={t('点击在透视 (Persp) 与俯视 (Top) 之间快速切换')}
      >
        {viewLabel}
      </button>
    </div>
  );
};
