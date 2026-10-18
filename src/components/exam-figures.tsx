import type {FigureType} from '@/domain/exams';

// Ready drawings for exam questions, drawn as SVG from a few labels and numbers so they print sharp at any size:
// geometry for mathematics, an inclined plane and vectors for physics, a benzene ring for chemistry.
export const figureNames: Record<FigureType, string> = {
  angle: 'زاوية على مستقيم',
  rightTriangle: 'مثلث قائم الزاوية',
  circle: 'دائرة ونصف قطرها',
  numberLine: 'خط الأعداد',
  coordinates: 'المستوى الإحداثي',
  incline: 'جسم على سطح مائل',
  pointsLine: 'مواضع جسم على خط مستقيم',
  vectors: 'متجهان متعامدان ومحصلتهما',
  benzene: 'حلقة البنزين',
};
type Field = {key: string; label: string; value: string};
export const figureFields: Record<FigureType, Field[]> = {
  angle: [
    {key: 'angle', label: 'قياس الزاوية (°)', value: '40'},
    {key: 'a', label: 'الرأس العلوي', value: 'A'},
    {key: 'b', label: 'رأس الزاوية', value: 'B'},
    {key: 'c', label: 'الطرف الأيمن', value: 'C'},
    {key: 'd', label: 'امتداد المستقيم (فارغ لإخفائه)', value: 'D'},
  ],
  rightTriangle: [
    {key: 'a', label: 'الرأس العلوي', value: 'A'},
    {key: 'b', label: 'رأس القائمة', value: 'B'},
    {key: 'c', label: 'الرأس الأيمن', value: 'C'},
    {key: 'ab', label: 'طول الضلع العمودي', value: '5 cm'},
    {key: 'bc', label: 'طول القاعدة', value: '12 cm'},
    {key: 'ac', label: 'طول الوتر (فارغ إذا مطلوب)', value: ''},
  ],
  circle: [
    {key: 'center', label: 'المركز', value: 'م'},
    {key: 'r', label: 'نصف القطر', value: 'r'},
  ],
  numberLine: [
    {key: 'from', label: 'من', value: '-5'},
    {key: 'to', label: 'إلى', value: '5'},
    {key: 'point', label: 'نقطة الحل (فارغ بلا نقطة)', value: ''},
    {key: 'closed', label: 'دائرة مغلقة؟ (نعم/لا)', value: 'لا'},
    {key: 'dir', label: 'التظليل (يمين/يسار/بلا)', value: 'بلا'},
  ],
  coordinates: [
    {key: 'min', label: 'أصغر قيمة', value: '-5'},
    {key: 'max', label: 'أكبر قيمة', value: '5'},
  ],
  incline: [{key: 'angle', label: 'زاوية الميل (°)', value: '30'}],
  pointsLine: [{key: 'points', label: 'أسماء النقاط (بفاصلة)', value: 'K, L, M, N'}],
  vectors: [
    {key: 'a', label: 'المتجه الأفقي', value: '8 N'},
    {key: 'b', label: 'المتجه العمودي', value: '6 N'},
    {key: 'r', label: 'المحصلة', value: 'R'},
  ],
  benzene: [],
};
export const figureDefaults = (type: FigureType) =>
  Object.fromEntries([...figureFields[type].map(f => [f.key, f.value]), ['size', 'medium']]) as Record<string, string>;
const widths = {small: 220, medium: 300, large: 400};
const num = (v: string | undefined, fallback: number) => {
  const n = Number(String(v ?? '').replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))));
  return Number.isFinite(n) && String(v ?? '').trim() !== '' ? n : fallback;
};
const ink = '#111';
const Label = ({
  x,
  y,
  children,
  anchor = 'middle',
  size = 13,
}: {
  x: number;
  y: number;
  children: string;
  anchor?: 'start' | 'middle' | 'end';
  size?: number;
}) =>
  children ? (
    <text x={x} y={y} fontSize={size} textAnchor={anchor} fill={ink} direction="ltr">
      {children}
    </text>
  ) : null;

export function ExamFigure({type, values}: {type: FigureType; values: Record<string, string>}) {
  const v = values;
  const width = widths[(v.size as keyof typeof widths) ?? 'medium'] ?? widths.medium;
  let body: React.ReactNode;
  let box = '0 0 300 200';
  if (type === 'angle') {
    const deg = Math.max(5, Math.min(175, num(v.angle, 40)));
    const r = (deg * Math.PI) / 180;
    const [bx, by] = [150, 160];
    const ax = bx + 130 * Math.cos(r),
      ay = by - 130 * Math.sin(r);
    const arcX = bx + 28 * Math.cos(r),
      arcY = by - 28 * Math.sin(r);
    body = (
      <>
        <line x1={bx} y1={by} x2={280} y2={by} stroke={ink} strokeWidth={1.6} />
        <line x1={bx} y1={by} x2={ax} y2={ay} stroke={ink} strokeWidth={1.6} />
        {v.d && <line x1={bx} y1={by} x2={30} y2={by} stroke={ink} strokeWidth={1.4} strokeDasharray="6 4" />}
        <path d={`M ${bx + 28} ${by} A 28 28 0 0 0 ${arcX} ${arcY}`} fill="none" stroke={ink} />
        <circle cx={bx} cy={by} r={3} fill={ink} />
        <Label
          x={bx + 48 * Math.cos(r / 2) + 6}
          y={by - 48 * Math.sin(r / 2) + 4}
          size={11}
        >{`${num(v.angle, 40)}°`}</Label>
        <Label x={bx} y={by + 20}>
          {v.b ?? ''}
        </Label>
        <Label x={286} y={by + 18}>
          {v.c ?? ''}
        </Label>
        <Label x={ax + 8} y={ay - 6}>
          {v.a ?? ''}
        </Label>
        {v.d && (
          <Label x={24} y={by + 18}>
            {v.d}
          </Label>
        )}
      </>
    );
  } else if (type === 'rightTriangle') {
    const [A, B, C] = [
      [70, 25],
      [70, 175],
      [260, 175],
    ];
    body = (
      <>
        <polygon points={`${A} ${B} ${C}`} fill="none" stroke={ink} strokeWidth={1.6} />
        <polyline points={`70,160 85,160 85,175`} fill="none" stroke={ink} />
        <Label x={A[0]} y={A[1] - 8}>
          {v.a ?? ''}
        </Label>
        <Label x={B[0] - 12} y={B[1] + 14}>
          {v.b ?? ''}
        </Label>
        <Label x={C[0] + 12} y={C[1] + 14}>
          {v.c ?? ''}
        </Label>
        <Label x={A[0] - 10} y={100} anchor="end" size={12}>
          {v.ab ?? ''}
        </Label>
        <Label x={165} y={194} size={12}>
          {v.bc ?? ''}
        </Label>
        <Label x={176} y={92} anchor="start" size={12}>
          {v.ac ?? ''}
        </Label>
      </>
    );
  } else if (type === 'circle') {
    body = (
      <>
        <circle cx={150} cy={100} r={80} fill="none" stroke={ink} strokeWidth={1.6} />
        <circle cx={150} cy={100} r={3} fill={ink} />
        <line x1={150} y1={100} x2={230} y2={100} stroke={ink} />
        <Label x={150} y={120}>
          {v.center ?? ''}
        </Label>
        <Label x={190} y={94} size={12}>
          {v.r ?? ''}
        </Label>
      </>
    );
  } else if (type === 'numberLine') {
    const from = Math.round(num(v.from, -5)),
      to = Math.max(from + 1, Math.round(num(v.to, 5)));
    const count = Math.min(30, to - from);
    const x = (n: number) => 20 + ((n - from) / count) * 260;
    const p = String(v.point ?? '').trim() === '' ? null : num(v.point, 0);
    const closed = /نعم|yes|مغلق/i.test(v.closed ?? '');
    const dir = /يمين|right/i.test(v.dir ?? '') ? 1 : /يسار|left/i.test(v.dir ?? '') ? -1 : 0;
    box = '0 0 300 80';
    body = (
      <>
        <line
          x1={8}
          y1={40}
          x2={292}
          y2={40}
          stroke={ink}
          strokeWidth={1.4}
          markerEnd="url(#arrow)"
          markerStart="url(#arrow)"
        />
        {Array.from({length: count + 1}, (_, i) => from + i).map(n => (
          <g key={n}>
            <line x1={x(n)} y1={34} x2={x(n)} y2={46} stroke={ink} />
            <Label x={x(n)} y={64} size={10}>
              {String(n)}
            </Label>
          </g>
        ))}
        {p !== null && dir !== 0 && (
          <line x1={x(p)} y1={40} x2={dir > 0 ? 286 : 14} y2={40} stroke="#1d4ed8" strokeWidth={4} opacity={0.75} />
        )}
        {p !== null && <circle cx={x(p)} cy={40} r={5} fill={closed ? ink : '#fff'} stroke={ink} strokeWidth={1.6} />}
      </>
    );
  } else if (type === 'coordinates') {
    const min = Math.round(num(v.min, -5)),
      max = Math.max(min + 2, Math.round(num(v.max, 5)));
    const n = Math.min(20, max - min);
    const step = 220 / n;
    const x = (k: number) => 40 + (k - min) * step;
    const y = (k: number) => 240 - (k - min) * step;
    box = '0 0 280 270';
    body = (
      <>
        {Array.from({length: n + 1}, (_, i) => min + i).map(k => (
          <g key={k}>
            <line x1={x(k)} y1={y(min)} x2={x(k)} y2={y(max)} stroke="#bbb" strokeWidth={0.6} />
            <line x1={x(min)} y1={y(k)} x2={x(max)} y2={y(k)} stroke="#bbb" strokeWidth={0.6} />
          </g>
        ))}
        {min <= 0 && max >= 0 && (
          <>
            <line
              x1={x(min) - 8}
              y1={y(0)}
              x2={x(max) + 12}
              y2={y(0)}
              stroke={ink}
              strokeWidth={1.4}
              markerEnd="url(#arrow)"
            />
            <line
              x1={x(0)}
              y1={y(min) + 8}
              x2={x(0)}
              y2={y(max) - 12}
              stroke={ink}
              strokeWidth={1.4}
              markerEnd="url(#arrow)"
            />
            <Label x={x(max) + 18} y={y(0) + 4} size={12}>
              x
            </Label>
            <Label x={x(0)} y={y(max) - 16} size={12}>
              y
            </Label>
            {Array.from({length: n + 1}, (_, i) => min + i)
              .filter(k => k !== 0)
              .map(k => (
                <g key={`t${k}`}>
                  <Label x={x(k)} y={y(0) + 13} size={8}>
                    {String(k)}
                  </Label>
                  <Label x={x(0) - 8} y={y(k) + 3} size={8} anchor="end">
                    {String(k)}
                  </Label>
                </g>
              ))}
          </>
        )}
      </>
    );
  } else if (type === 'incline') {
    const deg = Math.max(10, Math.min(60, num(v.angle, 30)));
    const r = (deg * Math.PI) / 180;
    const base = 240;
    const h = Math.min(170, base * Math.tan(r));
    const [L, R] = [30, 30 + base];
    const bottom = 190;
    const mid = 0.45;
    const px = R - base * mid,
      py = bottom - h * mid;
    body = (
      <>
        <polygon
          points={`${L},${bottom} ${R},${bottom} ${L},${bottom - h}`}
          fill="none"
          stroke={ink}
          strokeWidth={1.6}
        />
        <polyline
          points={`${L + 12},${bottom} ${L + 12},${bottom - 12} ${L},${bottom - 12}`}
          fill="none"
          stroke={ink}
        />
        <g transform={`translate(${px} ${py}) rotate(${-deg})`}>
          <rect x={-22} y={-36} width={44} height={36} fill="#d4d4d4" stroke={ink} strokeWidth={1.4} />
        </g>
        <path
          d={`M ${R - 34} ${bottom} A 34 34 0 0 0 ${R - 34 * Math.cos(r)} ${bottom - 34 * Math.sin(r)}`}
          fill="none"
          stroke={ink}
        />
        <Label x={R - 50} y={bottom - 6} size={11}>{`${deg}°`}</Label>
      </>
    );
  } else if (type === 'pointsLine') {
    const names = String(v.points ?? '')
      .split(/[،,]/)
      .map(x => x.trim())
      .filter(Boolean)
      .slice(0, 10);
    const gap = 240 / Math.max(1, names.length - 1);
    box = '0 0 300 70';
    body = (
      <>
        <line x1={10} y1={30} x2={292} y2={30} stroke={ink} strokeWidth={1.6} markerEnd="url(#arrow)" />
        {names.map((n, i) => (
          <g key={i}>
            <circle cx={25 + i * gap} cy={30} r={4} fill={ink} />
            <Label x={25 + i * gap} y={54}>
              {n}
            </Label>
          </g>
        ))}
      </>
    );
  } else if (type === 'vectors') {
    const [ox, oy] = [60, 170];
    body = (
      <>
        <line x1={ox} y1={oy} x2={250} y2={oy} stroke={ink} strokeWidth={2} markerEnd="url(#arrow)" />
        <line x1={ox} y1={oy} x2={ox} y2={40} stroke={ink} strokeWidth={2} markerEnd="url(#arrow)" />
        <line
          x1={ox}
          y1={oy}
          x2={246}
          y2={44}
          stroke="#1d4ed8"
          strokeWidth={2}
          strokeDasharray="7 4"
          markerEnd="url(#arrow)"
        />
        <line x1={250} y1={oy} x2={250} y2={44} stroke="#999" strokeDasharray="3 3" />
        <line x1={ox} y1={40} x2={246} y2={40} stroke="#999" strokeDasharray="3 3" />
        <Label x={155} y={oy + 20} size={12}>
          {v.a ?? ''}
        </Label>
        <Label x={ox - 8} y={105} anchor="end" size={12}>
          {v.b ?? ''}
        </Label>
        <Label x={160} y={98} size={12}>
          {v.r ?? ''}
        </Label>
      </>
    );
  } else {
    const pts = Array.from({length: 6}, (_, i) => {
      const a = (Math.PI / 3) * i + Math.PI / 6;
      return `${150 + 70 * Math.cos(a)},${100 + 70 * Math.sin(a)}`;
    }).join(' ');
    body = (
      <>
        <polygon points={pts} fill="none" stroke={ink} strokeWidth={1.8} />
        <circle cx={150} cy={100} r={42} fill="none" stroke={ink} strokeWidth={1.4} />
      </>
    );
  }
  return (
    <svg
      viewBox={box}
      width={width}
      role="img"
      aria-label={figureNames[type]}
      style={{display: 'inline-block', maxWidth: '100%', fontFamily: "'Times New Roman', serif"}}
    >
      <defs>
        <marker
          id="arrow"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M0,0 L10,5 L0,10 z" fill={ink} />
        </marker>
      </defs>
      {body}
    </svg>
  );
}
