import { Directive, HostListener, inject, input } from '@angular/core';
import { AnalyticsService } from './analytics.service';

@Directive({ selector: '[appTrackClick]' })
export class TrackClickDirective {
  private readonly analytics = inject(AnalyticsService);
  readonly appTrackClick = input.required<string>();

  @HostListener('click')
  trackClick(): void {
    this.analytics.track('cta_click', { cta: this.appTrackClick() });
  }
}
