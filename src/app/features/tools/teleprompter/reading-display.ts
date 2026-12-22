import {
  Component,
  ElementRef,
  afterRenderEffect,
  inject,
  input,
  DestroyRef,
  viewChild,
} from '@angular/core';
@Component({
  selector: 'app-reading-display',
  template:
    '<span #current>{{line()}}</span><span #upcoming [hidden]="!preview()">{{preview()}}</span>',
  styles: `
    :host {
      display: grid;
      grid-template-rows: minmax(0, 1fr);
      grid-auto-rows: 29%;
      width: 100%;
      height: 100%;
      padding: 1rem 5%;
      gap: 0.5rem;
    }
    span {
      display: flex;
      align-items: center;
      justify-content: center;
      line-height: 1.17;
      font-weight: 650;
      letter-spacing: -0.025em;
      overflow-wrap: anywhere;
      text-wrap: balance;
      min-height: 0;
    }
    span + span {
      color: var(--color-text-muted);
      font-weight: 400;
      align-items: start;
    }
    [hidden] {
      display: none;
    }
  `,
})
export class ReadingDisplay {
  readonly line = input.required<string>();
  readonly preview = input.required<string>();
  readonly size = input.required<number>();
  private readonly current = viewChild.required<ElementRef<HTMLElement>>('current');
  private readonly upcoming = viewChild.required<ElementRef<HTMLElement>>('upcoming');
  constructor() {
    const observer = new ResizeObserver(() => this.resize());
    observer.observe(inject(ElementRef).nativeElement);
    inject(DestroyRef).onDestroy(() => observer.disconnect());
    afterRenderEffect(() => {
      this.line();
      this.preview();
      this.resize();
    });
  }
  private resize() {
    this.fit(this.current().nativeElement, this.size());
    if (this.preview())
      this.fit(this.upcoming().nativeElement, Math.min(34, Math.round(this.size() * 0.52)));
  }
  private fit(element: HTMLElement, size: number) {
    element.style.fontSize = size + 'px';
    while (
      size > 12 &&
      (element.scrollHeight > element.clientHeight + 1 ||
        element.scrollWidth > element.clientWidth + 1)
    ) {
      size -= 2;
      element.style.fontSize = size + 'px';
    }
  }
}
