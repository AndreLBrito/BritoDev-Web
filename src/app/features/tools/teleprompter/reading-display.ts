import {
  Component,
  Signal,
  ElementRef,
  afterRenderEffect,
  inject,
  input,
  DestroyRef,
  viewChild,
  computed,
} from '@angular/core';

@Component({
  selector: 'app-reading-display',
  template: ` <span
    #track
    class="track"
    [style.font-size.px]="size()"
    [class.voice]="word() !== null"
  >
    @for (passage of lines(); track $index; let i = $index) {
      <span class="passage" [class.active]="i === index()" [class.past]="i < index()">
        @if (i === index() && word() !== null) {
          @for (token of tokens(); track $index) {
            <span [class.read]="$index < word()!" [class.current]="$index === word()!">{{
              token
            }}</span
            >{{ ' ' }}
          }
        } @else {
          {{ passage }}
        }
      </span>
    }
  </span>`,
  styles: `
    :host {
      display: block;
      width: 100%;
      height: 100%;
      overflow: clip;
      position: relative;
      mask-image: linear-gradient(transparent, #000 8%, #000 90%, transparent);
    }
    .track {
      display: block;
      position: absolute;
      inset: 0 4% auto;
      text-align: left;
      line-height: 1.32;
      letter-spacing: -0.018em;
      font-weight: 600;
      overflow-wrap: anywhere;
      transition: transform 65ms linear;
    }
    .track.voice {
      transition: transform 460ms ease-out;
    }
    .passage {
      text-wrap: pretty;
      display: block;
      color: var(--color-text-muted);
      transition: color 240ms;
    }
    .active {
      color: var(--color-text);
    }
    .past {
      opacity: 0.64;
    }
    .read {
      color: var(--color-lime);
    }
    .current {
      color: #ffe187;
      text-decoration: underline;
      text-underline-offset: 0.12em;
    }
    @media (prefers-reduced-motion: reduce) {
      .track,
      .track.voice,
      .passage {
        text-wrap: pretty;
        transition: none;
      }
    }
  `,
})
export class ReadingDisplay {
  readonly word = input<number | null>(null);
  readonly lines = input.required<string[]>();
  readonly index = input.required<number>();
  readonly fraction = input.required<Signal<number>>();
  readonly size = input.required<number>();
  protected readonly tokens = computed(() => this.lines()[this.index()].split(' '));
  private readonly viewport = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly track = viewChild.required<ElementRef<HTMLElement>>('track');
  constructor() {
    const observer = new ResizeObserver(() => this.position());
    observer.observe(this.viewport);
    inject(DestroyRef).onDestroy(() => observer.disconnect());
    afterRenderEffect(() => {
      this.lines();
      this.size();
      this.position();
    });
  }
  private position() {
    const track = this.track().nativeElement;
    const passage = track.children[this.index()] as HTMLElement;
    if (!passage) return;
    const height = this.viewport.clientHeight;
    const lineHeight = parseFloat(getComputedStyle(track).lineHeight);
    const anchor = Math.max(0, Math.min(lineHeight * 1.15, height * 0.36 - lineHeight / 2));
    let offset = passage.offsetTop;
    if (this.word() !== null) {
      const active = passage.children[Math.min(this.word()!, passage.children.length - 1)] as
        HTMLElement | undefined;
      if (active) offset = active.offsetTop;
    } else {
      // Move continuously through wrapped lines and into the next passage.
      const distance = passage.offsetHeight - (passage.nextElementSibling ? 0 : lineHeight);
      offset += this.fraction()() * Math.max(0, distance);
    }
    track.style.transform = 'translateY(' + (anchor - offset) + 'px)';
  }
}
