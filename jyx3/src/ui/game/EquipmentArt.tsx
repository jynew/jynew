import { useId } from 'react';

// The sample's numeric icon IDs point to a different inventory bank.
// Keep the silhouette and trim distinct at both thumbnail and inspection sizes.
const equipment = [
  '青竹杖',
  '佛拳',
  '破狼刀',
  '青铜剑',
  '青铜刀',
  '青铜棍',
  '怒马剑',
  '将军剑',
  '北望刀',
  '解牛刀',
  '惊鹭宝刀',
  '无际剑',
  '无际刀',
  '无际棍',
  '紫罂锥',
  '蛇牙针',
];
const enamel = [
  '#507b3b',
  '#9d5424',
  '#4c5056',
  '#43817d',
  '#a4632e',
  '#6f5245',
  '#af3331',
  '#6f2724',
  '#284575',
  '#705143',
  '#6399a3',
  '#553e74',
  '#633349',
  '#48446b',
  '#873483',
  '#30593e',
];
export function hasEquipmentArt(name: string) {
  return equipment.includes(name);
}
export function EquipmentArt({ name }: { name: string }) {
  const i = equipment.indexOf(name);
  const gold = useId(),
    paint = useId();
  const trim = 'url(#' + gold + ')',
    cloth = 'url(#' + paint + ')';
  const staff = /杖|棍/.test(name);
  const blade = name.endsWith('刀');
  const dart = /锥|针/.test(name);
  return (
    <svg
      className="ink-object"
      aria-hidden="true"
      viewBox="0 0 120 120"
      stroke="#39211b"
      strokeWidth="1.1"
      strokeLinejoin="round"
    >
      <defs>
        <linearGradient id={gold} gradientTransform="rotate(90 .5 .5)">
          <stop stopColor="#7b431c" />
          <stop offset=".27" stopColor="#ffd27d" />
          <stop offset=".45" stopColor="#ffedbf" />
          <stop offset=".8" stopColor="#c07a2c" />
          <stop offset="1" stopColor="#85481d" />
        </linearGradient>
        <linearGradient id={paint} gradientTransform="rotate(90 .5 .5)">
          <stop stopColor={enamel[i]} />
          <stop stopColor="#fdf3d5" offset=".17" />
          <stop stopColor={enamel[i]} offset=".36" />
          <stop stopColor={enamel[i]} offset=".72" />
          <stop stopColor="#261827" offset="1" />
        </linearGradient>
      </defs>
      <g transform="translate(60 60) rotate(-43)">
        {staff ? (
          <>
            <rect x="-60" y="-5" width="120" height="10" rx="4" fill={cloth} />
            {[-57, -48, -26, -5, 17, 38, 51].map((x) => (
              <rect key={x} x={x} y="-5.7" width={i ? 6 : 3.5} height="11.4" rx="1" fill={trim} />
            ))}
            <path
              d="M25 0Q32-22 60-15Q45-8 25 0M26 0Q32-13 30-31Q19-22 26 0"
              fill={i ? trim : '#779351'}
            />
            <path d="M-39-4V4M-36-4V4M-33-4V4M-18-4V4M-15-4V4" stroke="#eac278" />
          </>
        ) : dart ? (
          <>
            <path d="M-40 0L27 -7L39 0L27 7Z" fill={cloth} />
            <path d="M-42 0L19-1L-11 1Z" fill={trim} />
            <path d="M14 0Q11-15 32-18Q34-1 14 0Q17 14 35 14L29 1Z" fill={trim} />
            <circle r="9" cx="25" fill={cloth} />
            <circle r="5" cx="25" fill={trim} />
            <path d="M26 0Q16 23 -9 14T-40 19Q-23 16-11 21Q24 31 26 0" fill={enamel[i]} />
          </>
        ) : i === 1 ? (
          <g transform="rotate(24)">
            <path d="M-37-22L-9-22L5-32L32-24L40-6L32 17L-1 29L-30 20Z" fill={cloth} />
            <path d="M-36-27L-9-23L-6 27L-33 31Z" fill={trim} />
            {[0, 1, 2, 3].map((n) => (
              <rect key={n} x={7 + n * 3} y={-32 + n * 13} width="28" height="14" rx="6" fill={trim} />
            ))}
            <circle r="12" fill={trim} />
            <path d="M-6 0L0-9L6 0L0 9Z" fill="#a4342d" />
          </g>
        ) : (
          <>
            <path
              d={blade ? 'M-57-14Q-18-3 26-9L29 8Q-26 16-57-5Z' : 'M-59-5L27-8L27 8L-59 5Z'}
              fill={cloth}
            />
            <path
              d={
                blade
                  ? 'M-57-14L-50-12L-51-2L-57-5ZM-26-8L-22-8L-23 8L-27 6Z'
                  : 'M-59-6H-52V6H-59ZM-36-7H-31V7H-36Z'
              }
              fill={trim}
            />
            <path d="M-16 0L-5-5L6 0L-5 5ZM14-8H18V8H14Z" fill={trim} />
            <path d="M-9 0L-5-2L-1 0L-5 2Z" fill={enamel[i]} />
            <rect x="29" y="-4" width="31" height="8" rx="2" fill={cloth} />
            {[33, 37, 41, 45, 49, 53].map((x) => (
              <path key={x} d={'M' + x + ' -4l4 8'} stroke="#f7ca72" strokeWidth="1.4" />
            ))}
            <path
              d={blade ? 'M23-11L27-13L30-8V9L27 13L23 11Z' : 'M18-19L29-13L31 0L29 13L18 19L23 6V-6Z'}
              fill={trim}
            />
            <circle r="6.5" cx="26" fill={trim} />
            <circle r="3.6" cx="26" fill={enamel[i]} />
            <path d="M55-6H63L65 0L63 6H55Z" fill={trim} />
            <path d="M59 5Q57 20 40 17T20 25" fill="none" stroke="#95382a" strokeWidth="2.5" />
            <path d="M24 20L29 26Q23 37 5 37L11 33L0 30Q8 24 24 20Z" fill="#b6382a" />
            <path d="M6 30L23 23M12 34L25 26" stroke="#e9893f" fill="none" />
            <circle cx="27" cy="21" r="4" fill={trim} />
          </>
        )}
      </g>
    </svg>
  );
}
