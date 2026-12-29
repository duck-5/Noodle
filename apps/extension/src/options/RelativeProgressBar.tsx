import type { RelativePaceStatus } from '@tautracker/moodle-client';

interface RelativeProgressBarProps {
  semesterPercent: number;
  relativePercent?: number;
  relativeEnabled?: boolean;
  pace?: RelativePaceStatus;
  fillClass: string;
  isSingle?: boolean;
  tooltip?: string;
}

export function RelativeProgressBar({
  semesterPercent,
  relativePercent = 0,
  relativeEnabled = false,
  pace = 'empty',
  fillClass,
  isSingle = false,
  tooltip,
}: RelativeProgressBarProps) {
  const clampedSem = Math.max(0, Math.min(100, semesterPercent));
  const clampedRel = Math.max(0, Math.min(100, relativePercent));

  if (!relativeEnabled) {
    return (
      <div className={`progress-bar-bg semester-progress-track${isSingle ? ' is-single' : ''}`}>
        <div
          className={`progress-bar-fill semester-progress-fill ${fillClass}`}
          style={{ width: `${clampedSem}%` }}
        />
      </div>
    );
  }

  return (
    <div
      className={`progress-bar-bg semester-progress-track semester-progress-track-stacked${isSingle ? ' is-single' : ''}`}
      title={tooltip}
      aria-label={tooltip}
    >
      <div className="semester-ribbon-row">
        <div
          className={`semester-ribbon-fill ${fillClass}`}
          style={{ width: `${clampedSem}%` }}
        />
      </div>
      <div className="semester-ribbon-gap" aria-hidden="true" />
      <div className="semester-ribbon-row">
        <div
          className={`semester-ribbon-fill is-relative pace-${pace}`}
          style={{ width: `${clampedRel}%` }}
        />
      </div>
    </div>
  );
}
