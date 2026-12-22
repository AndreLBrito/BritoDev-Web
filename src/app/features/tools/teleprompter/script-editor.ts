import { Component, input, output, viewChild, ElementRef, signal } from '@angular/core';
import { copy } from './copy';
@Component({
  selector: 'app-script-editor',
  templateUrl: './script-editor.html',
  styleUrl: './script-editor.scss',
})
export class ScriptEditor {
  readonly labels = input.required<typeof copy.en>();
  readonly saved = output<string>();
  private readonly modal = viewChild.required<ElementRef<HTMLDialogElement>>('modal');
  protected readonly draft = signal('');
  protected readonly failed = signal(false);
  open(text: string) {
    this.draft.set(text);
    this.failed.set(false);
    this.modal().nativeElement.showModal();
  }
  protected async read(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    try {
      this.draft.set(await file.text());
      this.failed.set(false);
    } catch {
      this.failed.set(true);
    }
  }
}
