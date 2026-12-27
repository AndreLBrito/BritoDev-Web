import { Component, Input } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { shift, type Day } from './youtube-data';

export type Metric = 'views' | 'hours' | 'net' | 'likes' | 'interactions';
export interface Series {
  title: string;
  items: Day[];
}
export function graph(series: Series[], start: string, size: number, metric: Metric) {
  const dates = Array.from({ length: size }, (_, i) => shift(start, i));
  const values = series.map((s) => {
    const byDay = new Map(s.items.map((d) => [d.day, d]));
    return dates.map((day) => {
      const d = byDay.get(day);
      return d
        ? metric === 'net'
          ? d.subscribersGained - d.subscribersLost
          : metric === 'hours'
            ? d.estimatedMinutesWatched / 60
            : metric === 'interactions'
              ? d.likes + d.comments + d.shares
              : d[metric]
        : undefined;
    });
  });
  const nums = values.flat().filter((v): v is number => v != null);
  const min = Math.min(0, ...nums),
    max = Math.max(1, ...nums);
  const x = (i: number) => (size === 1 ? 500 : (i * 1000) / (size - 1));
  const y = (v: number) => 190 - (180 * (v - min)) / (max - min);
  const lines = values.map((row, j) => ({
    title: series[j].title,
    values: row,
    color: ['#b9f558', '#54d5ff', '#bd9bff', '#ffba68', '#ff8291'][j % 5],
    points: row.flatMap((v, i) => (v == null ? [] : [{ x: x(i), y: y(v) }])),
    path: row
      .map((v, i) => (v == null ? '' : (row[i - 1] == null ? 'M' : 'L') + x(i) + ' ' + y(v)))
      .join(' '),
  }));
  return { dates, lines, min, max, x };
}
@Component({
  selector: 'app-trend',
  imports: [DecimalPipe, DatePipe],
  template: ` @if (chart; as g) {
    @let i = index ?? g.dates.length - 1;
    <div class="legend">
      <b>{{ g.dates[i] | date: 'dd/MM/yyyy' }}</b>
      @for (line of g.lines; track $index) {
        <span
          ><i [style.background]="line.color"></i>{{ line.title }}
          <strong>{{ (line.values[i] | number: '1.0-1') ?? '—' }}</strong></span
        >
      }
    </div>
    <div class="plot">
      <div class="scale">
        @for (n of [g.max, (g.max + g.min) / 2, g.min]; track $index) {
          <span>{{ n | number: '1.0-1' }}</span>
        }
      </div>
      <div class="area">
        <svg viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true">
          @for (y of [10, 55, 100, 145, 190]; track y) {
            <path [attr.d]="'M0 ' + y + 'H1000'" stroke="#ffffff18" stroke-dasharray="5 5" />
          }
          @for (line of g.lines; track $index) {
            <path
              [attr.d]="line.path"
              [attr.stroke]="line.color"
              stroke-width="2.5"
              fill="none"
              stroke-linejoin="round"
              vector-effect="non-scaling-stroke"
            />
            @for (pt of line.points; track $index) {
              <circle [attr.cx]="pt.x" [attr.cy]="pt.y" r="3" [attr.fill]="line.color" />
            }
          }
          <path [attr.d]="'M' + g.x(i) + ' 0V200'" stroke="#ffffff80" stroke-dasharray="4 3" />
        </svg>
        <input
          type="range"
          min="0"
          [max]="g.dates.length - 1"
          [value]="i"
          [attr.aria-label]="label"
          [attr.aria-valuetext]="describe(i)"
          (input)="index = +$any($event.target).value"
          (pointermove)="hover($event)"
        />
        <div class="axis">
          @for (d of [0, 0.33, 0.67, 1]; track d) {
            <span>{{
              g.dates[round((g.dates.length - 1) * d)].slice(5).split('-').reverse().join('/')
            }}</span>
          }
        </div>
      </div>
    </div>
  }`,
  styles: `
    :host {
      display: block;
      font-variant-numeric: tabular-nums;
      color: #aebad0;
      font-size: 0.8rem;
    }
    .legend,
    .axis,
    .plot,
    .scale {
      display: flex;
      gap: 1rem;
    }
    .legend {
      flex-wrap: wrap;
      align-items: center;
      margin-bottom: 1rem;
    }
    b,
    strong {
      color: white;
    }
    i {
      display: inline-block;
      width: 0.55rem;
      height: 0.55rem;
      margin-right: 0.45rem;
      border-radius: 50%;
    }
    .axis,
    .scale {
      justify-content: space-between;
    }
    .scale {
      height: 12rem;
      flex-direction: column;
      text-align: right;
    }
    .area {
      flex: 1;
      min-width: 0;
      position: relative;
    }
    svg,
    input {
      width: 100%;
      height: 12rem;
      display: block;
      overflow: visible;
    }
    input {
      position: absolute;
      inset: 0;
      cursor: crosshair;
      opacity: 0;
      margin: 0;
    }
    .area:focus-within {
      outline: 2px solid #54d5ff;
    }
  `,
})
export class Trend {
  @Input() label = '';
  index?: number;
  round = Math.round;
  describe(i: number) {
    return (
      this.chart!.dates[i] +
      ' ' +
      this.chart!.lines.map((l) => l.title + ' ' + (l.values[i] ?? '—')).join(', ')
    );
  }
  chart?: ReturnType<typeof graph>;
  @Input() set data(g: ReturnType<typeof graph>) {
    if (this.chart?.dates.length !== g.dates.length) this.index = undefined;
    this.chart = g;
  }
  hover(e: PointerEvent) {
    this.index = Math.max(
      0,
      Math.min(
        this.chart!.dates.length - 1,
        Math.round(
          (e.offsetX / (e.target as HTMLElement).clientWidth) * (this.chart!.dates.length - 1),
        ),
      ),
    );
  }
}
